import { describe, expect, it } from 'vitest'

import type { McpServer } from '@shared/data/types/mcpServer'

import {
  buildMcpSchema,
  type McpFormValues,
  resolveMcpConfigInstallSource,
  resolveMcpConfigTransportType,
  showsEnvEditor,
  toMcpFormDefaultValues,
  toMcpServerFields
} from '../McpServerFields'

const stdioFormValues = (overrides: Partial<McpFormValues> = {}): McpFormValues => ({
  name: 'Test server',
  description: '',
  serverType: 'stdio',
  baseUrl: '',
  command: 'npx',
  registryUrl: '',
  args: '',
  env: '',
  isActive: false,
  headers: '',
  longRunning: false,
  timeout: undefined,
  provider: '',
  providerUrl: '',
  logoUrl: '',
  tags: [],
  ...overrides
})

describe('toMcpServerFields', () => {
  it('clears environment variables when the stdio env input is empty', () => {
    expect(toMcpServerFields(stdioFormValues()).env).toEqual({})
  })

  it('keeps the API key of a hosted built-in server that connects over HTTP', () => {
    // QVeris authenticates with env.QVERIS_API_KEY whatever transport it uses; dropping env
    // on save would leave a migrated or freshly installed server permanently unconfigurable.
    const values = stdioFormValues({
      serverType: 'streamableHttp',
      baseUrl: 'https://mcp.qveris.ai/mcp',
      command: '',
      env: 'QVERIS_API_KEY=secret'
    })

    expect(toMcpServerFields(values).env).toEqual({ QVERIS_API_KEY: 'secret' })
  })

  it('clears headers when the remote server headers input is empty', () => {
    const values = stdioFormValues({
      serverType: 'streamableHttp',
      baseUrl: 'https://example.com/mcp',
      command: ''
    })

    expect(toMcpServerFields(values).headers).toEqual({})
  })
})

describe('toMcpFormDefaultValues', () => {
  it('maps persisted server values into the initial form state', () => {
    const server = {
      id: '6559f6b3-0f0e-4dc7-aab8-8f0906a9eaa3',
      name: 'Remote server',
      type: 'streamableHttp',
      baseUrl: 'https://example.com/mcp',
      isActive: false
    } satisfies McpServer

    expect(toMcpFormDefaultValues(server)).toMatchObject({
      name: 'Remote server',
      serverType: 'streamableHttp',
      baseUrl: 'https://example.com/mcp'
    })
  })

  it('leaves a missing server type unset instead of guessing from the URL', () => {
    const server = {
      id: '756b5a35-63f0-43d5-ab5f-163619d8798b',
      name: 'Legacy remote server',
      baseUrl: 'https://example.com/sse',
      isActive: false
    } satisfies McpServer

    expect(toMcpFormDefaultValues(server).serverType).toBeUndefined()
  })

  it('normalizes the legacy online-package built-in transport without guessing other missing types', () => {
    const server = {
      id: '7676dffa-53d7-4c35-abbb-e30cd9b27169',
      name: '@cherry/mcp-auto-install',
      type: 'inMemory',
      command: 'npx',
      isActive: false
    } satisfies McpServer

    expect(toMcpFormDefaultValues(server).serverType).toBe('stdio')
  })
})

describe('resolveMcpConfigTransportType', () => {
  it('exposes stdio configuration for the online-package built-in server', () => {
    expect(resolveMcpConfigTransportType('inMemory', '@cherry/mcp-auto-install')).toBe('stdio')
  })

  it('keeps other built-in servers on the in-memory configuration', () => {
    expect(resolveMcpConfigTransportType('inMemory', '@cherry/memory')).toBe('inMemory')
  })
})

describe('resolveMcpConfigInstallSource', () => {
  it('preserves the built-in identity of a legacy auto-install server', () => {
    expect(
      resolveMcpConfigInstallSource({
        name: '@cherry/mcp-auto-install',
        type: 'inMemory'
      })
    ).toBe('builtin')
  })

  it('does not classify other legacy servers as built-in', () => {
    expect(
      resolveMcpConfigInstallSource({
        name: 'Legacy server',
        type: 'inMemory'
      })
    ).toBeUndefined()
  })
})

describe('buildMcpSchema', () => {
  it('requires the command used by the online-package built-in server', () => {
    const result = buildMcpSchema((key) => key).safeParse(
      stdioFormValues({
        name: '@cherry/mcp-auto-install',
        serverType: 'inMemory',
        command: ''
      })
    )

    expect(result.success).toBe(false)
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({ path: ['command'], message: 'settings.mcp.command' })
    )
  })
})

describe('showsEnvEditor', () => {
  it('offers env wherever the runtime reads it', () => {
    expect(showsEnvEditor('stdio')).toBe(true)
    expect(showsEnvEditor('inMemory')).toBe(true)
  })

  it('offers env to a hosted built-in that authenticates with one, such as QVeris', () => {
    expect(showsEnvEditor('streamableHttp', true)).toBe(true)
  })

  it('hides env from remote servers that never read it', () => {
    // flomo and Nowledge Mem are built-in HTTP servers with no env consumer.
    expect(showsEnvEditor('streamableHttp')).toBe(false)
    expect(showsEnvEditor('sse')).toBe(false)
  })
})

describe('API key field', () => {
  const remote = (overrides: Partial<McpFormValues>) =>
    stdioFormValues({ serverType: 'streamableHttp', baseUrl: 'https://example.com/mcp', command: '', ...overrides })

  it.each(['abc123', '  abc123\n', 'Bearer abc123', 'bearer\n abc123\r\n', '\tBEARER   abc123 '])(
    'sends one Bearer prefix and no stray whitespace for %j',
    (apiKey) => {
      expect(toMcpServerFields(remote({ apiKey })).headers).toEqual({ Authorization: 'Bearer abc123' })
    }
  )

  it.each(['', '  \n', 'Bearer ', 'Bearer'])('adds no Authorization header for %j', (apiKey) => {
    expect(toMcpServerFields(remote({ apiKey, headers: 'X-Org=1' })).headers).toEqual({ 'X-Org': '1' })
    expect(toMcpServerFields(remote({ apiKey, headers: 'authorization=Basic typed' })).headers).toEqual({
      authorization: 'Basic typed'
    })
  })

  it('replaces an Authorization header typed under headers, whatever its case', () => {
    const fields = toMcpServerFields(remote({ apiKey: 'abc123', headers: 'authorization=Bearer old\nX-Org=1' }))

    expect(fields.headers).toEqual({ 'X-Org': '1', Authorization: 'Bearer abc123' })
  })

  it('stays editable as a header line that saves back unchanged', () => {
    const apiKey = `a#b%25c"d'e=f$g\\h`
    const saved = toMcpServerFields(remote({ apiKey })).headers
    const form = toMcpFormDefaultValues({ id: '1', name: 'x', isActive: false, type: 'streamableHttp', headers: saved })

    expect(toMcpServerFields(remote({ headers: form.headers })).headers).toEqual({ Authorization: `Bearer ${apiKey}` })
  })

  it('never reaches a stdio server', () => {
    const fields = toMcpServerFields(stdioFormValues({ apiKey: 'abc123' }))

    expect(fields.headers).toBeUndefined()
    expect(JSON.stringify(fields)).not.toContain('abc123')
  })

  // `Headers` rejects these with a message that quotes the whole value, which would put the key in logs.
  it.each(['abc 123', 'abc\n123', 'abc\u0000', 'ключ', 'abc\u200b'])(
    'rejects %j without repeating it in the message',
    (apiKey) => {
      const result = buildMcpSchema((key) => key).safeParse(remote({ apiKey }))

      expect(result.error?.issues).toEqual([
        expect.objectContaining({ path: ['apiKey'], message: 'settings.mcp.apiKeyInvalid' })
      ])
    }
  )

  it('ignores an unusable key left behind after switching to stdio', () => {
    expect(buildMcpSchema((key) => key).safeParse(stdioFormValues({ apiKey: 'abc 123' })).success).toBe(true)
  })
})
