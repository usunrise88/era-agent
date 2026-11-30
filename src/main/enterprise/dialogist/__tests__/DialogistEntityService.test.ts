import { UnauthorizedError } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as BrandModule from '@shared/utils/brand'

const mocks = vi.hoisted(() => ({ findByIdOrName: vi.fn(), dialogistAuth: true }))

vi.mock('@data/services/McpServerService', () => ({
  mcpServerService: { findByIdOrName: mocks.findByIdOrName }
}))

vi.mock('@shared/utils/brand', async (importOriginal) => {
  const actual = await importOriginal<typeof BrandModule>()
  return {
    ...actual,
    getActiveBrand: () => ({ ...actual.getActiveBrand(), features: { dialogistAuth: mocks.dialogistAuth } })
  }
})

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { MockApplicationUtils } from '@test-mocks/main/application'

import { BuiltinMcpServerNames } from '@shared/utils/mcp'

import {
  DIALOGIST_LIST_FRESH_MS,
  DIALOGIST_LIST_KEEP_MS,
  DIALOGIST_LIST_TIMEOUT_MS,
  DialogistEntityService
} from '../DialogistEntityService'

const server = { id: 'mcp-dialogist', name: BuiltinMcpServerNames.dialogist, installSource: 'builtin', isActive: true }
const listTools = vi.fn()
const callTool = vi.fn()
let org = 'org-a'

const answer = (...names: string[]) => ({
  content: [{ type: 'text', text: '' }],
  structuredContent: { robots: names.map((name, index) => ({ id: `robot-${index}`, name })) }
})
const names = async (service: DialogistEntityService) =>
  (await service.list('robot')).entities.map((entity) => entity.name)

describe('DialogistEntityService', () => {
  let service: DialogistEntityService

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    mocks.dialogistAuth = true
    mocks.findByIdOrName.mockReturnValue(server)
    listTools.mockResolvedValue([{ name: 'forge_robots_list' }])
    callTool.mockResolvedValue(answer('Первый'))
    org = 'org-a'
    MockApplicationUtils.resetServices()
    MockApplicationUtils.setService('McpRuntimeService', { listTools, callTool })
    MockApplicationUtils.setService('DialogistAuthService', {
      getState: () => ({ activeOrgId: org, provisioning: { profile: { sub: 'person' } } })
    })
    service = new DialogistEntityService()
  })

  afterEach(() => {
    vi.useRealTimers()
    MockApplicationUtils.resetServices()
  })

  it('lists through the read-only tool without an interaction context that could open a sign-in', async () => {
    expect(await service.list('robot')).toEqual({ status: 'ok', entities: [{ id: 'robot-0', name: 'Первый' }] })
    expect(callTool).toHaveBeenCalledWith({ serverId: server.id, name: 'forge_robots_list', args: {} })
  })

  it.each([
    ['the server is switched off', () => mocks.findByIdOrName.mockReturnValue({ ...server, isActive: false })],
    [
      'a server a person added only has the same name',
      () => mocks.findByIdOrName.mockReturnValue({ ...server, installSource: 'manual' })
    ],
    ['the brand has no Dialogist', () => (mocks.dialogistAuth = false)]
  ])('is unavailable when %s', async (_reason, arrange) => {
    arrange()

    expect((await service.list('robot')).status).toBe('unavailable')
    expect(listTools).not.toHaveBeenCalled()
  })

  it.each([
    ['unauthorized', () => listTools.mockRejectedValue(new Error('connect', { cause: new UnauthorizedError() }))],
    ['forbidden', () => listTools.mockResolvedValue([{ name: 'atlas_kb_list' }])],
    [
      'forbidden',
      () => callTool.mockResolvedValue({ isError: true, content: [{ type: 'text', text: '403 Forbidden' }] })
    ],
    ['error', () => callTool.mockRejectedValue(new Error('ECONNREFUSED'))],
    ['error', () => callTool.mockResolvedValue({ content: [{ type: 'text', text: '<html>' }] })]
  ] as const)('reports %s', async (status, arrange) => {
    arrange()

    expect(await service.list('robot')).toEqual({ status, entities: [] })
  })

  it('answers from the cache at once and refreshes behind an old answer', async () => {
    await service.list('robot')
    callTool.mockResolvedValue(answer('Второй'))

    expect(await names(service)).toEqual(['Первый'])
    expect(callTool).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(DIALOGIST_LIST_FRESH_MS)
    expect(await names(service)).toEqual(['Первый'])
    await vi.advanceTimersByTimeAsync(0)
    expect(await names(service)).toEqual(['Второй'])
  })

  it('keeps the old names through a network failure but drops them once the sign-in is lost', async () => {
    await service.list('robot')
    await vi.advanceTimersByTimeAsync(DIALOGIST_LIST_FRESH_MS)
    callTool.mockRejectedValue(new Error('ECONNRESET'))
    await service.list('robot')
    await vi.advanceTimersByTimeAsync(0)
    expect(await names(service)).toEqual(['Первый'])
    await vi.advanceTimersByTimeAsync(0)

    listTools.mockRejectedValue(new UnauthorizedError())
    await service.list('robot')
    await vi.advanceTimersByTimeAsync(0)
    expect((await service.list('robot')).status).toBe('unauthorized')
  })

  it('does not show one organization the names of another', async () => {
    await service.list('robot')
    org = 'org-b'
    callTool.mockResolvedValue(answer('Чужой'))

    expect(await names(service)).toEqual(['Чужой'])
  })

  it('asks again once a cached answer is too old to show', async () => {
    await service.list('robot')
    await vi.advanceTimersByTimeAsync(DIALOGIST_LIST_KEEP_MS)
    callTool.mockResolvedValue(answer('Второй'))

    expect(await names(service)).toEqual(['Второй'])
  })

  it('stops waiting for a silent server and uses the answer that arrives later', async () => {
    let reply!: (value: unknown) => void
    callTool.mockReturnValue(new Promise((resolve) => (reply = resolve)))

    const first = service.list('robot')
    await vi.advanceTimersByTimeAsync(DIALOGIST_LIST_TIMEOUT_MS)
    expect((await first).status).toBe('error')

    reply(answer('Поздний'))
    await vi.advanceTimersByTimeAsync(0)
    expect(await names(service)).toEqual(['Поздний'])
    expect(callTool).toHaveBeenCalledTimes(1)
  })
})
