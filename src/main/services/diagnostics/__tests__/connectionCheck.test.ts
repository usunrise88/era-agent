import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConnectionCheckItem, ConnectionCheckItemId } from '@shared/ipc/schemas/diagnostics'

const mocks = vi.hoisted(() => ({
  auth: {
    getState: vi.fn(),
    getRefreshFailure: vi.fn((): string | null => null),
    getIssuerUrl: vi.fn(() => 'https://id.example.test')
  },
  provisioning: { fetchProvisioning: vi.fn(), refresh: vi.fn() },
  atlas: { getMe: vi.fn(), listKnowledgeBases: vi.fn() },
  webSession: { getSupport: vi.fn(), getHandoffFailure: vi.fn() },
  runtime: { checkHealth: vi.fn(), restartServer: vi.fn(), listTools: vi.fn() },
  network: { isOnline: vi.fn(), effectiveProxy: vi.fn() },
  model: {
    modelId: 'demo-model',
    modelName: 'Demo model',
    supportsModelListing: true,
    listModels: vi.fn(),
    checkConversation: vi.fn()
  },
  cache: new Map<string, unknown>(),
  servers: vi.fn()
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory({
    DialogistAuthService: mocks.auth,
    DialogistProvisioningService: mocks.provisioning,
    AtlasKnowledgeService: mocks.atlas,
    DialogistWebSessionService: mocks.webSession,
    McpRuntimeService: mocks.runtime,
    NetworkService: mocks.network,
    AiService: { prepareModelCheck: () => mocks.model },
    CacheService: { getShared: (key: string) => mocks.cache.get(key) },
    PreferenceService: {
      get: (key: string) =>
        ({ 'chat.default_model_id': 'dialogist::demo-model', 'app.dist.test_plan.enabled': false })[key]
    }
  } as Record<string, unknown>)
})
vi.mock('@data/services/McpServerService', () => ({ mcpServerService: { list: mocks.servers } }))

import { connectionCheckService } from '../connectionCheck'

const org = { id: 'org-1', slug: 'demo', name: 'Демо-стенд', role: 'editor', status: 'active' }
const provisioning = {
  profile: { active_org: org },
  ai_gateway: { enabled: true },
  atlas: { enabled: true }
}

async function check(): Promise<Record<ConnectionCheckItemId, ConnectionCheckItem>> {
  const { items } = await connectionCheckService.check()
  return Object.fromEntries(items.map((item) => [item.id, item])) as Record<ConnectionCheckItemId, ConnectionCheckItem>
}

describe('connectionCheckService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.cache.clear()
    mocks.auth.getState.mockReturnValue({ phase: 'signed-in', expiresAt: 1_900_000_000_000, provisioning })
    mocks.provisioning.fetchProvisioning.mockResolvedValue(provisioning)
    mocks.atlas.getMe.mockResolvedValue({ role: 'editor' })
    mocks.atlas.listKnowledgeBases.mockResolvedValue({ total: 3 })
    mocks.webSession.getSupport.mockReturnValue('supported')
    mocks.webSession.getHandoffFailure.mockReturnValue(null)
    mocks.runtime.checkHealth.mockResolvedValue(true)
    mocks.network.isOnline.mockReturnValue(true)
    mocks.network.effectiveProxy.mockResolvedValue({ effective: 'DIRECT' })
    mocks.model.listModels.mockResolvedValue(['demo-model'])
    mocks.model.checkConversation.mockResolvedValue(undefined)
    mocks.servers.mockReturnValue({ items: [{ id: 'server-1', name: 'Demo tools' }] })
    mocks.cache.set('mcp.status.server-1', { state: 'connected' })
    mocks.cache.set('mcp.tools.server-1', [{}, {}])
  })

  it('reports a healthy setup without applying, restarting or billing anything', async () => {
    const items = await check()

    expect(Object.values(items).map(({ id, status }) => [id, status])).toEqual([
      ['dialogist', 'ok'],
      ['model', 'ok'],
      ['atlas', 'ok'],
      ['mcp', 'ok'],
      ['web_session', 'ok'],
      ['proxy', 'ok'],
      ['update', 'ok']
    ])
    expect(items.atlas.values).toEqual({ bases: 3, role: 'editor' })
    expect(items.mcp.values).toEqual({ connected: 1, total: 1, tools: 2 })
    expect(mocks.provisioning.refresh).not.toHaveBeenCalled()
    expect(mocks.runtime.restartServer).not.toHaveBeenCalled()
    expect(mocks.runtime.listTools).not.toHaveBeenCalled()
    expect(mocks.model.checkConversation).not.toHaveBeenCalled()
  })

  it('tells an expired sign-in from a never made one', async () => {
    mocks.auth.getState.mockReturnValue({ phase: 'signed-out', sessionExpiredError: 'invalid_grant' })

    const items = await check()

    expect(items.dialogist).toMatchObject({ state: 'expired', failure: 'dialogist_signed_out', error: 'invalid_grant' })
    expect(items.model).toMatchObject({ status: 'error', failure: 'dialogist_signed_out' })
    expect(items.atlas).toMatchObject({ status: 'off', state: 'needs_sign_in' })
    expect(mocks.provisioning.fetchProvisioning).not.toHaveBeenCalled()
  })

  it('names why each part fails and keeps the original text', async () => {
    mocks.atlas.getMe.mockRejectedValue(Object.assign(new Error('Admin role required'), { status: 403 }))
    mocks.model.listModels.mockRejectedValue(new Error('net::ERR_CERT_AUTHORITY_INVALID'))
    mocks.webSession.getHandoffFailure.mockReturnValue({ reason: 'web_session_not_allowed' })
    mocks.network.isOnline.mockReturnValue(false)

    const items = await check()

    expect(items.atlas).toMatchObject({ status: 'error', failure: 'forbidden', error: 'Admin role required' })
    expect(items.model).toMatchObject({ status: 'error', failure: 'certificate' })
    expect(items.web_session).toMatchObject({ state: 'refused', error: 'web_session_not_allowed' })
    expect(items.proxy).toMatchObject({ state: 'offline', failure: 'offline' })
  })

  it('shows the proxy the model goes through, even when the ID server bypasses it', async () => {
    mocks.auth.getState.mockReturnValue({
      phase: 'signed-in',
      provisioning: { ...provisioning, ai_gateway: { enabled: true, base_url: 'https://gateway.example.test/v1' } }
    })
    mocks.network.effectiveProxy.mockImplementation(async (url: string) => ({
      effective: url.includes('gateway') ? 'PROXY proxy.example.test:3128; DIRECT' : 'DIRECT'
    }))

    const { proxy } = await check()

    expect(proxy).toMatchObject({ state: 'proxy', values: { proxy: 'proxy.example.test:3128' } })
  })

  it('shows a server whose attempts ran out, and one that stopped answering', async () => {
    mocks.servers.mockReturnValue({
      items: [
        { id: 'server-1', name: 'Demo tools' },
        { id: 'server-2', name: 'Second' }
      ]
    })
    mocks.cache.set('mcp.status.server-2', { state: 'error', retryStopped: true, lastError: 'refused' })
    mocks.runtime.checkHealth.mockResolvedValue(false)

    const { mcp } = await check()

    expect(mcp).toMatchObject({ status: 'error', state: 'stopped' })
    expect(mcp.servers).toEqual([
      { id: 'server-1', name: 'Demo tools', state: 'error', toolCount: 2, retryStopped: false },
      { id: 'server-2', name: 'Second', state: 'error', toolCount: 0, retryStopped: true, error: 'refused' }
    ])
  })

  it('sends the paid request only from the trial, and keeps its result for the report', async () => {
    mocks.model.checkConversation.mockRejectedValue(Object.assign(new Error('Too Many Requests'), { statusCode: 429 }))

    const trial = await connectionCheckService.trialModel()

    expect(trial).toMatchObject({ modelName: 'Demo model', failure: 'rate_limit', error: 'Too Many Requests' })
    expect(mocks.model.checkConversation).toHaveBeenCalledOnce()
    await expect(connectionCheckService.snapshot()).resolves.toMatchObject({ modelTrial: trial })
    expect(mocks.model.checkConversation).toHaveBeenCalledOnce()
  })
})
