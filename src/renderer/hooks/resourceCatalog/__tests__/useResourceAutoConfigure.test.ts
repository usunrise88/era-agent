import { MockUseDataApiUtils } from '@test-mocks/renderer/useDataApi'
import { mockRendererLoggerService } from '@test-mocks/RendererLoggerService'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useResourceAutoConfigure } from '../useResourceAutoConfigure'

type GenerateInput = {
  content: string
  signal?: AbortSignal
  onTextDelta?: (delta: string) => void
  onFinishReason?: (finishReason: string) => void
}
const fetchGenerate = vi.hoisted(() => vi.fn<(input: GenerateInput) => Promise<string>>())
const installPreset = vi.hoisted(() => vi.fn())

vi.mock('@renderer/utils/aiGeneration', () => ({ fetchGenerate }))
vi.mock('@renderer/hooks/useSkills', () => ({
  useInstalledSkills: () => ({
    loading: false,
    skills: [
      { id: 'skill-review', name: 'Review', source: 'marketplace', isGlobalEnabled: true },
      { id: 'skill-builtin', name: 'Builtin', source: 'builtin', isGlobalEnabled: true },
      { id: 'skill-off', name: 'Off', source: 'marketplace', isGlobalEnabled: false }
    ]
  })
}))
vi.mock('@renderer/hooks/useKnowledgeBase', () => ({
  useKnowledgeBases: () => ({ isLoading: false, bases: [{ id: 'kb-docs', name: 'Docs' }] })
}))
vi.mock('@renderer/hooks/useMcpServer', () => ({
  useMcpServers: () => ({
    isLoading: false,
    mcpServers: [
      {
        id: 'mcp-github',
        name: 'GitHub',
        type: 'streamableHttp',
        isActive: true,
        headers: { Authorization: 'Bearer invented-mcp-key' }
      },
      { id: 'mcp-inactive', name: 'Inactive', type: 'stdio', isActive: false },
      { id: 'mcp-browser', name: '@cherry/browser', type: 'inMemory', isActive: true },
      {
        id: 'mcp-sequential',
        name: '@cherry/sequentialthinking',
        type: 'inMemory',
        isActive: true,
        installSource: 'builtin'
      }
    ]
  })
}))

describe('useResourceAutoConfigure', () => {
  beforeEach(() => {
    MockUseDataApiUtils.resetMocks()
    installPreset.mockReset()
    MockUseDataApiUtils.mockMutationWithTrigger('POST', '/mcp-servers/install-preset', installPreset)
  })

  it('never links builtin or disabled skills, or inactive or browser MCP servers', async () => {
    fetchGenerate.mockResolvedValue(
      JSON.stringify({
        name: 'Reviewer',
        prompt: 'You review.',
        skillIds: ['skill-review', 'skill-builtin', 'skill-off'],
        mcpServerIds: ['mcp-github', 'mcp-inactive', 'mcp-browser'],
        knowledgeBaseIds: ['kb-docs']
      })
    )
    const { result } = renderHook(() => useResourceAutoConfigure('agent'))

    const draft = await result.current.generate({
      agentType: 'claude-code',
      purpose: 'Review PRs',
      name: '',
      signal: new AbortController().signal
    })

    expect(result.current.ready).toBe(true)
    expect(draft).toMatchObject({
      skillIds: ['skill-review'],
      mcpServerIds: ['mcp-github'],
      knowledgeBaseIds: ['kb-docs']
    })
    const offered = fetchGenerate.mock.calls[0][0].content
    for (const hidden of ['skill-builtin', 'skill-off', 'mcp-inactive', 'mcp-browser', 'invented-mcp-key']) {
      expect(offered).not.toContain(hidden)
    }
  })

  it('offers uninstalled configuration-free featured MCP servers by preset ID, never ones that need configuration', async () => {
    fetchGenerate.mockResolvedValue(
      JSON.stringify({
        name: 'Researcher',
        prompt: 'You research.',
        mcpServerIds: ['preset:@cherry/fetch', 'preset:@cherry/brave-search', 'preset:@cherry/sequentialthinking']
      })
    )
    const { result } = renderHook(() => useResourceAutoConfigure('assistant'))

    const draft = await result.current.generate({
      agentType: 'claude-code',
      purpose: 'Research the web',
      name: '',
      signal: new AbortController().signal
    })

    const offered = fetchGenerate.mock.calls.at(-1)![0].content
    expect(offered).toContain('preset:@cherry/fetch')
    // Brave Search needs an API key; sequential thinking is already installed and listed by its own ID.
    expect(offered).not.toContain('preset:@cherry/brave-search')
    expect(offered).not.toContain('preset:@cherry/sequentialthinking')
    expect(draft?.mcpServerIds).toEqual(['preset:@cherry/fetch'])
  })

  it('installs picked featured servers once, active, and swaps in their new IDs', async () => {
    installPreset.mockResolvedValue({ id: 'mcp-fetch-new', name: '@cherry/fetch' })
    const { result } = renderHook(() => useResourceAutoConfigure('agent'))

    const ids = await result.current.installFeaturedMcpServers(['mcp-github', 'preset:@cherry/fetch'])

    expect(ids).toEqual(['mcp-github', 'mcp-fetch-new'])
    expect(installPreset).toHaveBeenCalledWith({ body: { name: '@cherry/fetch', activate: true } })
  })

  it('fails when a featured server cannot be installed', async () => {
    installPreset.mockRejectedValue(new Error('npm offline'))
    const { result } = renderHook(() => useResourceAutoConfigure('agent'))

    await expect(result.current.installFeaturedMcpServers(['preset:@cherry/fetch'])).rejects.toThrow('npm offline')
  })

  describe('a reply that cannot be read', () => {
    const usable = JSON.stringify({ name: 'Reviewer', prompt: 'You review.' })
    const unusable = 'Sure! What should the reviewer be called?'
    const request = (signal = new AbortController().signal) => ({
      agentType: 'claude-code' as const,
      purpose: 'Review PRs',
      name: '',
      signal
    })
    let warn: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
      fetchGenerate.mockReset()
      warn = vi.spyOn(mockRendererLoggerService, 'warn').mockImplementation(() => {})
    })

    it('asks once more, with the same request and cancellation, and uses the second reply', async () => {
      fetchGenerate.mockResolvedValueOnce(unusable).mockResolvedValueOnce(usable)
      const { result } = renderHook(() => useResourceAutoConfigure('agent'))
      const signal = new AbortController().signal

      const draft = await result.current.generate(request(signal))

      expect(draft).toMatchObject({ name: 'Reviewer', prompt: 'You review.' })
      expect(fetchGenerate).toHaveBeenCalledTimes(2)
      expect(fetchGenerate.mock.calls[1][0]).toMatchObject({ content: fetchGenerate.mock.calls[0][0].content, signal })
      expect(fetchGenerate.mock.calls[0][0].signal).toBe(signal)
    })

    it('does not ask again when the first reply is readable', async () => {
      fetchGenerate.mockResolvedValue(usable)
      const { result } = renderHook(() => useResourceAutoConfigure('agent'))

      await result.current.generate(request())

      expect(fetchGenerate).toHaveBeenCalledTimes(1)
    })

    it('asks exactly twice, then gives up with null so the wizard shows its usual message', async () => {
      fetchGenerate.mockResolvedValue(unusable)
      const { result } = renderHook(() => useResourceAutoConfigure('agent'))

      await expect(result.current.generate(request())).resolves.toBeNull()

      expect(fetchGenerate).toHaveBeenCalledTimes(2)
    })

    it('does not ask again after a failed request, which has its own message', async () => {
      fetchGenerate.mockRejectedValue(new Error('Provider is down'))
      const { result } = renderHook(() => useResourceAutoConfigure('agent'))

      await expect(result.current.generate(request())).rejects.toThrow('Provider is down')

      expect(fetchGenerate).toHaveBeenCalledTimes(1)
    })

    it('clears the progress shown for the unreadable reply before the second one streams', async () => {
      fetchGenerate.mockImplementationOnce(async ({ onTextDelta }) => {
        onTextDelta?.('{"name":"Reviewer","prompt":"You rev')
        return 'cut off, no usable fields'
      })
      fetchGenerate.mockResolvedValueOnce(usable)
      const { result } = renderHook(() => useResourceAutoConfigure('agent'))
      const onProgress = vi.fn()

      await result.current.generate({ ...request(), onProgress })

      expect(onProgress.mock.calls.map(([progress]) => progress.prompt)).toEqual(['You rev', ''])
    })

    it('logs how the reply ended and only its two ends, once per unreadable reply', async () => {
      const reply = `START-${'x'.repeat(1000)}-MIDDLE-${'y'.repeat(1000)}-END`
      fetchGenerate.mockImplementation(async ({ onFinishReason }) => {
        onFinishReason?.('length')
        return reply
      })
      const { result } = renderHook(() => useResourceAutoConfigure('agent'))

      await result.current.generate(request())

      expect(warn).toHaveBeenCalledTimes(2)
      const [message, details] = warn.mock.calls[0] as [string, Record<string, unknown>]
      expect(message).toBe('Auto configure reply could not be read')
      expect(details).toMatchObject({ kind: 'agent', attempt: 1, length: reply.length, finishReason: 'length' })
      expect(details.head).toBe(reply.slice(0, 300))
      expect(details.tail).toBe(reply.slice(-300))
      expect(JSON.stringify(details)).not.toContain('MIDDLE')
      expect(warn.mock.calls[1][1]).toMatchObject({ attempt: 2 })
    })

    it('logs an empty reply without failing, and nothing for a readable one', async () => {
      fetchGenerate.mockResolvedValueOnce('').mockResolvedValueOnce(usable)
      const { result } = renderHook(() => useResourceAutoConfigure('agent'))

      await expect(result.current.generate(request())).resolves.toMatchObject({ name: 'Reviewer' })

      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0][1]).toMatchObject({ length: 0, head: '', tail: '' })
    })
  })
})
