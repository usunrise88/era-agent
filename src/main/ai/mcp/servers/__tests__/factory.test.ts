import path from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { McpServer } from '@shared/data/types/mcpServer'
import { getActiveBrand } from '@shared/utils/brand'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory({})
})

const { MockApplicationUtils } = await import('@test-mocks/main/application')

const { createBuiltinMcpEndpoint, getBuiltinAutoInstallEnv, resolveBuiltinExternalMcpServer } =
  await import('../factory')

const server = (overrides: Partial<McpServer>): McpServer => ({
  id: 'id',
  name: 'custom',
  type: 'stdio',
  isActive: true,
  ...overrides
})

describe('getBuiltinAutoInstallEnv', () => {
  const autoInstall = {
    name: BuiltinMcpServerNames.mcpAutoInstall,
    command: 'npx',
    installSource: 'builtin' as const
  }
  const cherryOwnedPaths = {
    MCP_REGISTRY_PATH: path.resolve('/mock/feature.mcp.registry_file'),
    MCP_SETTINGS_PATH: path.resolve('/mock/feature.mcp.auto_install_settings_file')
  }

  it('keeps the cache and config writes inside the Cherry tree whether or not an npm mirror is set', () => {
    expect(getBuiltinAutoInstallEnv(server(autoInstall))).toEqual(cherryOwnedPaths)
    expect(getBuiltinAutoInstallEnv(server({ ...autoInstall, registryUrl: 'https://npm.example' }))).toEqual(
      cherryOwnedPaths
    )
  })

  it('leaves every other server alone', () => {
    const other = server({ name: 'my-server', command: 'node' })
    const collision = server({ name: BuiltinMcpServerNames.mcpAutoInstall, installSource: 'manual', command: 'npx' })
    const prefix = server({
      name: `${BuiltinMcpServerNames.mcpAutoInstall}-custom`,
      installSource: 'builtin',
      command: 'npx'
    })

    expect(getBuiltinAutoInstallEnv(other)).toEqual({})
    expect(getBuiltinAutoInstallEnv(collision)).toEqual({})
    expect(getBuiltinAutoInstallEnv(prefix)).toEqual({})
  })
})

describe('resolveBuiltinExternalMcpServer', () => {
  const qveris = (apiKey?: string) =>
    server({
      name: BuiltinMcpServerNames.qveris,
      type: 'streamableHttp',
      installSource: 'builtin',
      env: { QVERIS_API_KEY: apiKey ?? '' }
    })

  beforeEach(() => {
    MockApplicationUtils.resetServices()
  })

  it('resolves the Dialogist endpoint from provisioning and falls back to the preset default', () => {
    const dialogist = server({
      name: BuiltinMcpServerNames.dialogist,
      type: 'streamableHttp',
      installSource: 'builtin',
      baseUrl: 'https://mcp.dialogist.cc/mcp'
    })

    // No provisioning yet → the preset default URL, upgraded with the brand's APP header.
    expect(resolveBuiltinExternalMcpServer(dialogist)).toMatchObject({
      type: 'streamableHttp',
      baseUrl: 'https://mcp.dialogist.cc/mcp',
      headers: { APP: getActiveBrand().name }
    })

    // A tenant-provisioned URL wins over the preset default.
    MockApplicationUtils.setService('DialogistAuthService', {
      getState: () => ({ provisioning: { mcp: { url: 'https://mcp.acme.internal/mcp' } } })
    })
    expect(resolveBuiltinExternalMcpServer(dialogist)).toMatchObject({
      type: 'streamableHttp',
      baseUrl: 'https://mcp.acme.internal/mcp'
    })
  })

  it('attaches the configured QVeris API key as a fallback Bearer header', () => {
    expect(resolveBuiltinExternalMcpServer(qveris('secret')).headers).toEqual({ Authorization: 'Bearer secret' })
  })

  it('connects QVeris through OAuth sign-in by default when no API key is configured', () => {
    const resolved = resolveBuiltinExternalMcpServer(qveris())
    expect(resolved.headers?.Authorization).toBeUndefined()
    expect(resolved.type).toBe('streamableHttp')
    expect(resolveBuiltinExternalMcpServer(qveris('   ')).headers?.Authorization).toBeUndefined()
  })

  it('resolves builtin HTTP endpoints and preserves configured headers', () => {
    const activeBrandName = getActiveBrand().name
    expect(
      resolveBuiltinExternalMcpServer(
        server({ name: BuiltinMcpServerNames.flomo, installSource: 'builtin', headers: { Existing: 'value' } })
      )
    ).toMatchObject({
      type: 'streamableHttp',
      baseUrl: 'https://flomoapp.com/mcp',
      headers: { Existing: 'value', APP: activeBrandName }
    })
    expect(
      resolveBuiltinExternalMcpServer(server({ name: BuiltinMcpServerNames.nowledgeMem, installSource: 'builtin' }))
    ).toMatchObject({
      type: 'streamableHttp',
      baseUrl: 'http://127.0.0.1:14242/mcp',
      headers: { APP: activeBrandName }
    })
  })

  it('leaves non-builtin servers and manual name collisions unchanged', () => {
    const custom = server({ name: 'custom-server', baseUrl: 'https://example.com/mcp' })
    const collision = server({
      name: BuiltinMcpServerNames.flomo,
      installSource: 'manual',
      baseUrl: 'https://example.com/custom-flomo'
    })
    expect(resolveBuiltinExternalMcpServer(custom)).toBe(custom)
    expect(resolveBuiltinExternalMcpServer(collision)).toBe(collision)
  })
})

describe('createBuiltinMcpEndpoint', () => {
  it('rejects a name with no in-process implementation', async () => {
    await expect(createBuiltinMcpEndpoint(BuiltinMcpServerNames.mcpAutoInstall)).rejects.toThrow(
      /Unknown in-memory MCP server/
    )
  })
})
