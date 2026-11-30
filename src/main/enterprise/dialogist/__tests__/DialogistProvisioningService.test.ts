import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  net: { fetch: vi.fn() }
}))

import { setupTestDatabase } from '@test-helpers/db'
import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import { mockMainLoggerService } from '@test-mocks/MainLoggerService'

const authMock = vi.hoisted(() => ({
  phase: 'signed-in' as 'signed-in' | 'signed-out',
  issuerUrl: 'https://sso.acme.internal',
  activeOrgId: 'org-acme' as string | null,
  accessToken: 'jwt-access-123' as string | null,
  updateProvisioningSnapshot: vi.fn(),
  onSessionChanged: vi.fn(() => ({ dispose: vi.fn() }))
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { MockApplicationUtils } from '@test-mocks/main/application'

import { application } from '@application'
import { agentTable } from '@data/db/schemas/agent'
import { assistantTable } from '@data/db/schemas/assistant'
import { preferenceTable } from '@data/db/schemas/preference'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { BaseService } from '@main/core/lifecycle'
import {
  DIALOGIST_DEFAULT_CONTEXT_WINDOW,
  DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS,
  DIALOGIST_PROVIDER_ID
} from '@shared/data/presets/dialogist'
import { DEFAULT_ASSISTANT_SETTINGS } from '@shared/data/types/assistant'
import { ENDPOINT_TYPE } from '@shared/data/types/model'

import { DialogistProvisioningService } from '../DialogistProvisioningService'

describe('DialogistProvisioningService', () => {
  const dbh = setupTestDatabase()

  beforeEach(() => {
    BaseService.resetInstances()
    vi.clearAllMocks()
    MockMainPreferenceServiceUtils.resetMocks()
    MockApplicationUtils.resetServices()
    authMock.phase = 'signed-in'
    authMock.issuerUrl = 'https://sso.acme.internal'
    authMock.activeOrgId = 'org-acme'
    authMock.accessToken = 'jwt-access-123'

    MockApplicationUtils.setService('DialogistAuthService', {
      getState: () => ({
        phase: authMock.phase,
        issuerUrl: authMock.issuerUrl,
        activeOrgId: authMock.activeOrgId,
        expiresAt: Date.now() + 600_000,
        provisioningStatus: 'idle',
        provisioningError: null,
        lastSyncedAt: null,
        provisioning: null
      }),
      getIssuerUrl: () => authMock.issuerUrl,
      getActiveOrgId: () => authMock.activeOrgId,
      getAccessToken: vi.fn(async () => authMock.accessToken),
      setLoginSettledHook: vi.fn(),
      onSessionChanged: authMock.onSessionChanged,
      updateProvisioningSnapshot: authMock.updateProvisioningSnapshot
    })
  })

  afterEach(() => {
    MockApplicationUtils.resetServices()
  })

  it('fetches dynamic provisioning, syncs dialogist provider without secrets, and switches legacy defaults', async () => {
    // Seed legacy Cherry + custom OpenAI providers/models so FK constraints on assistant.modelId are satisfied.
    dbh.db
      .insert(userProviderTable)
      .values([
        {
          providerId: 'cherryai',
          presetProviderId: 'cherryai',
          name: 'CherryAI',
          defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
          apiKeys: [],
          isEnabled: true,
          orderKey: 'a0'
        },
        {
          providerId: 'openai',
          presetProviderId: 'openai',
          name: 'OpenAI',
          defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
          apiKeys: [],
          isEnabled: true,
          orderKey: 'a1'
        }
      ])
      .run()
    dbh.db
      .insert(userModelTable)
      .values([
        {
          id: 'cherryai::qwen3',
          providerId: 'cherryai',
          modelId: 'qwen3',
          name: 'Qwen3',
          capabilities: [],
          supportsStreaming: true,
          isEnabled: true,
          isHidden: false,
          orderKey: 'a0'
        },
        {
          id: 'openai::gpt-4o',
          providerId: 'openai',
          modelId: 'gpt-4o',
          name: 'GPT-4o',
          capabilities: [],
          supportsStreaming: true,
          isEnabled: true,
          isHidden: false,
          orderKey: 'a0'
        }
      ])
      .run()
    dbh.db
      .insert(assistantTable)
      .values([
        {
          id: 'ast-cherry',
          name: 'Default',
          emoji: '🍒',
          prompt: '',
          settings: DEFAULT_ASSISTANT_SETTINGS,
          modelId: 'cherryai::qwen3',
          orderKey: 'a0'
        },
        {
          id: 'ast-empty',
          name: 'Empty',
          emoji: '✨',
          prompt: '',
          settings: DEFAULT_ASSISTANT_SETTINGS,
          modelId: null,
          orderKey: 'a1'
        },
        {
          id: 'ast-custom',
          name: 'Custom',
          emoji: '🤖',
          prompt: '',
          settings: DEFAULT_ASSISTANT_SETTINGS,
          modelId: 'openai::gpt-4o',
          orderKey: 'a2'
        }
      ])
      .run()
    dbh.db
      .insert(preferenceTable)
      .values({ scope: 'default', key: 'chat.default_model_id', value: 'cherryai::qwen3' })
      .run()

    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://sso.acme.internal/api/v1/agent/provisioning?org=org-acme')
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer jwt-access-123')

      return new Response(
        JSON.stringify({
          ai_gateway: {
            enabled: true,
            base_url: 'https://sso.acme.internal/api/v1/ai/v1',
            default_model: 'gpt-4.1-mini',
            context_window: 200000,
            max_output_tokens: 16384
          },
          atlas: {
            enabled: true,
            base_url: 'https://atlas.acme.internal',
            audience: 'atlas',
            token_endpoint: 'https://sso.acme.internal/api/v1/agent/token',
            state: 'active',
            roles: ['editor']
          },
          mcp: {
            enabled: true,
            url: 'https://mcp.acme.internal/sse',
            oauth_metadata_url: null
          },
          installation: {
            id: 'inst-1',
            name: { en: 'Acme Enterprise' },
            portal_url: 'https://sso.acme.internal/portal'
          },
          profile: {
            sub: 'usr-1',
            email: 'alice@acme.internal',
            name: 'Alice Admin',
            active_org: {
              id: 'org-acme',
              name: 'Acme Corp',
              slug: 'acme',
              role: 'admin',
              status: 'active',
              suspend_reason: null
            },
            orgs: [
              {
                id: 'org-acme',
                name: 'Acme Corp',
                slug: 'acme',
                role: 'admin',
                status: 'active',
                suspend_reason: null
              }
            ]
          },
          products: []
        }),
        { status: 200 }
      )
    })

    const service = new DialogistProvisioningService({ fetchFn })
    await service.refresh()

    const [providerRow] = dbh.db
      .select()
      .from(userProviderTable)
      .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
      .all()

    expect(providerRow).toMatchObject({
      providerId: DIALOGIST_PROVIDER_ID,
      name: 'Dialogist',
      isEnabled: true,
      apiKeys: [],
      endpointConfigs: {
        'openai-chat-completions': { baseUrl: 'https://sso.acme.internal/api/v1/ai/v1' }
      }
    })

    const [modelRow] = dbh.db
      .select()
      .from(userModelTable)
      .where(eq(userModelTable.id, 'dialogist::gpt-4.1-mini'))
      .all()
    expect(modelRow).toMatchObject({
      providerId: DIALOGIST_PROVIDER_ID,
      modelId: 'gpt-4.1-mini',
      contextWindow: 200000,
      maxOutputTokens: 16384,
      isEnabled: true
    })

    const assistants = dbh.db.select().from(assistantTable).all()
    expect(assistants.find((a) => a.id === 'ast-cherry')?.modelId).toBe('dialogist::gpt-4.1-mini')
    expect(assistants.find((a) => a.id === 'ast-empty')?.modelId).toBe('dialogist::gpt-4.1-mini')
    expect(assistants.find((a) => a.id === 'ast-custom')?.modelId).toBe('openai::gpt-4o')

    const prefService = application.get('PreferenceService')
    expect(prefService.setMultiple).toHaveBeenCalledWith(
      expect.objectContaining({
        'chat.default_model_id': 'dialogist::gpt-4.1-mini'
      })
    )
    expect(authMock.updateProvisioningSnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: 'ready',
        resolvedActiveOrgId: 'org-acme'
      })
    )
  })

  it('uses fallback contextWindow and maxOutputTokens when omitted and retries once on 401', async () => {
    const getAccessToken = vi.fn().mockResolvedValueOnce('stale-jwt').mockResolvedValueOnce('fresh-jwt')
    MockApplicationUtils.setService('DialogistAuthService', {
      getState: () => ({
        phase: 'signed-in',
        issuerUrl: 'https://id.dialogist.cc',
        activeOrgId: null,
        expiresAt: Date.now() + 600_000,
        provisioningStatus: 'idle',
        provisioningError: null,
        lastSyncedAt: null,
        provisioning: null
      }),
      getIssuerUrl: () => 'https://id.dialogist.cc',
      getActiveOrgId: () => null,
      getAccessToken,
      setLoginSettledHook: vi.fn(),
      onSessionChanged: authMock.onSessionChanged,
      updateProvisioningSnapshot: authMock.updateProvisioningSnapshot
    })

    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ai_gateway: {
              enabled: true,
              base_url: 'https://gw.dialogist.cc/v1',
              default_model: 'qwen-max'
            },
            atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
            mcp: { enabled: false, url: null, oauth_metadata_url: null },
            installation: { id: 'inst-cloud', name: { en: 'Dialogist Cloud' }, portal_url: 'https://id.dialogist.cc' },
            profile: { sub: 'usr-2', email: 'bob@example.com', name: 'Bob', active_org: null, orgs: [] },
            products: []
          }),
          { status: 200 }
        )
      )

    const service = new DialogistProvisioningService({ fetchFn })
    await service.refresh()

    expect(getAccessToken).toHaveBeenNthCalledWith(2, { forceRefresh: true })
    const [modelRow] = dbh.db.select().from(userModelTable).where(eq(userModelTable.id, 'dialogist::qwen-max')).all()
    expect(modelRow).toMatchObject({
      contextWindow: DIALOGIST_DEFAULT_CONTEXT_WINDOW,
      maxOutputTokens: DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS
    })
  })

  it('moves a stale dialogist default onto the model the gateway now reports', async () => {
    // An installed 0.3.1 left the preference and the model row on the retired id.
    dbh.db
      .insert(userProviderTable)
      .values({
        providerId: DIALOGIST_PROVIDER_ID,
        presetProviderId: DIALOGIST_PROVIDER_ID,
        name: 'Dialogist',
        endpointConfigs: {
          [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: { baseUrl: 'https://gw.dialogist.cc/v1' }
        },
        defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
        apiKeys: [],
        isEnabled: true,
        orderKey: 'a0'
      })
      .run()
    dbh.db
      .insert(userModelTable)
      .values({
        id: 'dialogist::qwen-3.8-27b',
        providerId: DIALOGIST_PROVIDER_ID,
        modelId: 'qwen-3.8-27b',
        name: 'Qwen 3.8 27B',
        capabilities: [],
        supportsStreaming: true,
        isEnabled: true,
        isHidden: false,
        orderKey: 'a0'
      })
      .run()
    dbh.db
      .insert(assistantTable)
      .values({
        id: 'ast-stale',
        name: 'Default',
        emoji: '✨',
        prompt: '',
        settings: DEFAULT_ASSISTANT_SETTINGS,
        modelId: 'dialogist::qwen-3.8-27b',
        orderKey: 'a0'
      })
      .run()
    dbh.db
      .insert(userProviderTable)
      .values({
        providerId: 'openai',
        presetProviderId: 'openai',
        name: 'OpenAI',
        defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
        apiKeys: [],
        isEnabled: true,
        orderKey: 'a1'
      })
      .run()
    dbh.db
      .insert(userModelTable)
      .values({
        id: 'openai::gpt-4o',
        providerId: 'openai',
        modelId: 'gpt-4o',
        name: 'GPT-4o',
        capabilities: [],
        supportsStreaming: true,
        isEnabled: true,
        isHidden: false,
        orderKey: 'a0'
      })
      .run()
    // The seeded builtin Agents carry the same stale row id; only the assistant was migrated.
    dbh.db
      .insert(agentTable)
      .values([
        {
          id: 'agent-assistant',
          type: 'pi-durable',
          name: 'Era Assistant',
          instructions: '',
          model: 'dialogist::qwen-3.8-27b',
          orderKey: 'a0'
        },
        {
          id: 'agent-support',
          type: 'pi-durable',
          name: 'Era Support',
          instructions: '',
          model: 'dialogist::qwen-3.8-27b',
          planModel: 'dialogist::qwen-3.8-27b',
          orderKey: 'a1'
        },
        {
          id: 'agent-own',
          type: 'pi-durable',
          name: 'My Agent',
          instructions: '',
          model: 'openai::gpt-4o',
          orderKey: 'a2'
        },
        {
          // A seeded agent with no model at all: provisioning is the first moment a model
          // exists for the organization, so it fills the gap instead of leaving it empty.
          id: 'agent-empty',
          type: 'pi-durable',
          name: 'Era Support (fresh)',
          instructions: '',
          model: null,
          orderKey: 'a3'
        }
      ])
      .run()
    dbh.db
      .insert(preferenceTable)
      .values({ scope: 'default', key: 'chat.default_model_id', value: 'dialogist::qwen-3.8-27b' })
      .run()

    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ai_gateway: {
              enabled: true,
              base_url: 'https://gw.dialogist.cc/v1',
              default_model: 'qwen3.6'
            },
            atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
            mcp: { enabled: false, url: null, oauth_metadata_url: null },
            installation: { id: 'inst-cloud', name: { en: 'Dialogist Cloud' }, portal_url: 'https://id.dialogist.cc' },
            profile: { sub: 'usr-4', email: 'dave@example.com', name: 'Dave', active_org: null, orgs: [] },
            products: []
          }),
          { status: 200 }
        )
    )

    const service = new DialogistProvisioningService({ fetchFn })
    await service.refresh()

    const prefService = application.get('PreferenceService')
    expect(prefService.setMultiple).toHaveBeenCalledWith(
      expect.objectContaining({ 'chat.default_model_id': 'dialogist::qwen3.6' })
    )

    const [newModel] = dbh.db.select().from(userModelTable).where(eq(userModelTable.id, 'dialogist::qwen3.6')).all()
    expect(newModel).toMatchObject({
      providerId: DIALOGIST_PROVIDER_ID,
      modelId: 'qwen3.6',
      // The gateway id is an alias; the user must see the model it actually serves.
      name: 'Qwen 3.8 27B',
      isEnabled: true
    })

    const [staleModel] = dbh.db
      .select()
      .from(userModelTable)
      .where(eq(userModelTable.id, 'dialogist::qwen-3.8-27b'))
      .all()
    // Kept for message history's foreign key, but no longer offered as a default.
    expect(staleModel.isHidden).toBe(true)

    const [assistant] = dbh.db.select().from(assistantTable).where(eq(assistantTable.id, 'ast-stale')).all()
    expect(assistant.modelId).toBe('dialogist::qwen3.6')

    // Agent rows point at their model by row id too: leaving them on the retired row is what
    // made the composer ask for a model on agents that already had one.
    const agents = Object.fromEntries(
      dbh.db
        .select()
        .from(agentTable)
        .all()
        .map((row) => [row.id, row])
    )
    expect(agents['agent-assistant'].model).toBe('dialogist::qwen3.6')
    expect(agents['agent-support'].model).toBe('dialogist::qwen3.6')
    expect(agents['agent-support'].planModel).toBe('dialogist::qwen3.6')
    // A user's own model choice is untouched.
    expect(agents['agent-own'].model).toBe('openai::gpt-4o')
    // An agent seeded without a model gets the provisioned one.
    expect(agents['agent-empty'].model).toBe('dialogist::qwen3.6')
  })

  it('keeps a third-party default model the user chose', async () => {
    dbh.db
      .insert(userProviderTable)
      .values([
        {
          providerId: 'openai',
          presetProviderId: 'openai',
          name: 'OpenAI',
          defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
          apiKeys: [],
          isEnabled: true,
          orderKey: 'a0'
        },
        {
          providerId: DIALOGIST_PROVIDER_ID,
          presetProviderId: DIALOGIST_PROVIDER_ID,
          name: 'Dialogist',
          defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
          apiKeys: [],
          isEnabled: true,
          orderKey: 'a1'
        }
      ])
      .run()
    dbh.db
      .insert(userModelTable)
      .values({
        id: 'openai::gpt-4o',
        providerId: 'openai',
        modelId: 'gpt-4o',
        name: 'GPT-4o',
        capabilities: [],
        supportsStreaming: true,
        isEnabled: true,
        isHidden: false,
        orderKey: 'a0'
      })
      .run()
    dbh.db
      .insert(preferenceTable)
      .values({ scope: 'default', key: 'chat.default_model_id', value: 'openai::gpt-4o' })
      .run()

    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ai_gateway: { enabled: true, base_url: 'https://gw.dialogist.cc/v1', default_model: 'qwen3.6' },
            atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
            mcp: { enabled: false, url: null, oauth_metadata_url: null },
            installation: { id: 'inst-cloud', name: { en: 'Dialogist Cloud' }, portal_url: 'https://id.dialogist.cc' },
            profile: { sub: 'usr-5', email: 'erin@example.com', name: 'Erin', active_org: null, orgs: [] },
            products: []
          }),
          { status: 200 }
        )
    )

    const service = new DialogistProvisioningService({ fetchFn })
    await service.refresh()

    const prefService = application.get('PreferenceService')
    const updates = vi.mocked(prefService.setMultiple).mock.calls.at(-1)?.[0] ?? {}
    expect(updates).not.toHaveProperty('chat.default_model_id')
  })

  it('disables the provider and warns when the gateway returns no base URL', async () => {
    // The seeder scaffold enables nothing; a prior successful sync is what a broken
    // response must be able to undo, so start from an enabled Dialogist provider.
    dbh.db
      .insert(userProviderTable)
      .values({
        providerId: DIALOGIST_PROVIDER_ID,
        presetProviderId: DIALOGIST_PROVIDER_ID,
        name: 'Dialogist',
        endpointConfigs: {
          [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: { baseUrl: 'https://gw.dialogist.cc/v1' }
        },
        defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
        apiKeys: [],
        isEnabled: true,
        orderKey: 'a0'
      })
      .run()

    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ai_gateway: { enabled: true, base_url: '   ', default_model: 'qwen-max' },
            atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
            mcp: { enabled: false, url: null, oauth_metadata_url: null },
            installation: { id: 'inst-cloud', name: { en: 'Dialogist Cloud' }, portal_url: 'https://id.dialogist.cc' },
            profile: { sub: 'usr-3', email: 'carol@example.com', name: 'Carol', active_org: null, orgs: [] },
            products: []
          }),
          { status: 200 }
        )
    )

    const service = new DialogistProvisioningService({ fetchFn })
    await service.refresh()

    const [providerRow] = dbh.db
      .select()
      .from(userProviderTable)
      .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
      .all()
    expect(providerRow.isEnabled).toBe(false)
    // The last known gateway URL survives a blip; only the enable flag flips.
    expect(providerRow.endpointConfigs).toEqual({
      [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: { baseUrl: 'https://gw.dialogist.cc/v1' }
    })
    expect(mockMainLoggerService.warn).toHaveBeenCalledWith(
      'Dialogist provisioning returned no AI gateway base URL',
      expect.objectContaining({ aiGatewayEnabled: true })
    )
  })
})
