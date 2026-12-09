import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// `app.getLocale` is real Electron surface: main-process `t()` reads it to name the provisioned agents.
vi.mock('electron', () => ({
  app: { getLocale: () => 'en-US' },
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
import { agentSessionTable } from '@data/db/schemas/agentSession'
import { assistantTable } from '@data/db/schemas/assistant'
import { mcpServerTable } from '@data/db/schemas/mcpServer'
import { preferenceTable } from '@data/db/schemas/preference'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { CherryAssistantSeeder } from '@data/db/seeding/seeders/cherryAssistantSeeder'
import { CherrySupportSeeder } from '@data/db/seeding/seeders/cherrySupportSeeder'
import { DialogistMcpServerSeeder } from '@data/db/seeding/seeders/dialogistMcpServerSeeder'
import { agentService } from '@data/services/AgentService'
import '@data/services/AgentSessionMessageService'
import { modelService } from '@data/services/ModelService'
import { providerRegistryService } from '@data/services/ProviderRegistryService'
import { providerService } from '@data/services/ProviderService'
import { encodeReasoningInvocation, resolveReasoningInvocation } from '@main/ai/utils/reasoningSerializers'
import { BaseService } from '@main/core/lifecycle'
import { DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS, DIALOGIST_PROVIDER_ID } from '@shared/data/presets/dialogist'
import { DEFAULT_ASSISTANT_SETTINGS } from '@shared/data/types/assistant'
import { ENDPOINT_TYPE } from '@shared/data/types/model'
import { dialogistProvisioningSchema } from '@shared/ipc/schemas/dialogist'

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
    // A gateway that sends no window is taken to serve the 512K Qwen 4 gets by default.
    expect(modelRow).toMatchObject({
      contextWindow: 524_288,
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

  describe('Qwen 4 model', () => {
    const MODEL_ID = 'qwen4-35b-a3b'

    /** The row Era 0.4.3 wrote for a model it knew nothing about. */
    function insertRowFrom043(columns: Partial<typeof userModelTable.$inferInsert> = {}) {
      dbh.db
        .insert(userProviderTable)
        .values({
          providerId: DIALOGIST_PROVIDER_ID,
          presetProviderId: DIALOGIST_PROVIDER_ID,
          name: 'Dialogist',
          defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
          apiKeys: [],
          isEnabled: true,
          orderKey: 'a0'
        })
        .run()
      dbh.db
        .insert(userModelTable)
        .values({
          id: `${DIALOGIST_PROVIDER_ID}::${MODEL_ID}`,
          providerId: DIALOGIST_PROVIDER_ID,
          modelId: MODEL_ID,
          name: MODEL_ID,
          capabilities: [],
          supportsStreaming: true,
          contextWindow: 131_072,
          maxOutputTokens: 32_768,
          orderKey: 'a0',
          ...columns
        })
        .run()
    }

    function provision(aiGateway: object = {}) {
      new DialogistProvisioningService().syncLocalProviderAndDefaults(
        dialogistProvisioningSchema.parse({
          ai_gateway: {
            enabled: true,
            base_url: 'https://gw.dialogist.cc/v1',
            default_model: MODEL_ID,
            context_window: 262_144,
            max_output_tokens: 65_536,
            ...aiGateway
          },
          atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
          mcp: { enabled: false, url: null, oauth_metadata_url: null },
          installation: { id: 'inst-cloud', name: { en: 'Dialogist Cloud' }, portal_url: 'https://id.dialogist.cc' },
          profile: { sub: 'usr-9', email: 'frank@example.com', name: 'Frank', active_org: null, orgs: [] },
          products: []
        })
      )
      return modelService.getByKey(DIALOGIST_PROVIDER_ID, MODEL_ID)
    }

    /** The request parameters one composer choice turns into. */
    function requestParams(selection: 'default' | 'none' | 'low' | 'medium' | 'xhigh') {
      const model = modelService.getByKey(DIALOGIST_PROVIDER_ID, MODEL_ID)
      const profile = providerRegistryService.resolveReasoningProfile(
        providerService.getByProviderId(DIALOGIST_PROVIDER_ID),
        model
      )
      return encodeReasoningInvocation(resolveReasoningInvocation({ selection, model, profile: profile.wire }))
    }

    it('gives an installed row vision and reasoning, with the provisioned limits', () => {
      insertRowFrom043()

      expect(provision()).toMatchObject({
        name: 'Qwen 4 35B A3B',
        capabilities: expect.arrayContaining(['image-recognition', 'function-call', 'reasoning']),
        inputModalities: ['text', 'image'],
        reasoning: expect.objectContaining({ selectableEfforts: ['low', 'high', 'xhigh', 'none'] }),
        contextWindow: 262_144,
        maxOutputTokens: 65_536
      })
    })

    it('keeps the capabilities and default effort the user set themselves', () => {
      insertRowFrom043({
        capabilities: ['reasoning'],
        inputModalities: ['text'],
        inputModalitiesExplicit: true,
        reasoning: { defaultEffort: 'low' }
      })

      expect(provision()).toMatchObject({
        capabilities: ['reasoning'],
        inputModalities: ['text'],
        userDefaultReasoningEffort: 'low'
      })
    })

    it('leaves the server default alone until an effort is chosen, then really switches thinking off', () => {
      insertRowFrom043()
      provision()

      expect(requestParams('default')).toEqual({})
      expect(requestParams('none')).toEqual({
        chat_template_kwargs: { enable_thinking: false, reasoning_effort: 'off' }
      })
      expect(requestParams('low')).toEqual({
        chat_template_kwargs: { enable_thinking: true, reasoning_effort: 'low' }
      })
      expect(requestParams('xhigh')).toEqual({
        chat_template_kwargs: { enable_thinking: true, reasoning_effort: 'xhigh' }
      })
      // The chat template rejects efforts it does not know.
      expect(requestParams('medium')).toEqual({
        chat_template_kwargs: { enable_thinking: true, reasoning_effort: 'high' }
      })
    })
  })

  describe('provisioned Dialogist agent', () => {
    const GATEWAY = { enabled: true, base_url: 'https://gw.dialogist.cc/v1', default_model: 'org-model-x' }

    beforeEach(() => {
      MockMainPreferenceServiceUtils.setPreferenceValue('app.language', 'ru-RU')
    })

    /** One provisioning pass in a fresh service instance, as after an app restart. */
    async function provision(aiGateway: object = GATEWAY) {
      BaseService.resetInstances()
      const fetchFn = async () =>
        new Response(
          JSON.stringify({
            ai_gateway: aiGateway,
            atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
            mcp: { enabled: false, url: null, oauth_metadata_url: null },
            installation: { id: 'inst-cloud', name: { en: 'Dialogist Cloud' }, portal_url: 'https://id.dialogist.cc' },
            profile: { sub: 'usr-9', email: 'frank@example.com', name: 'Frank', active_org: null, orgs: [] },
            products: []
          }),
          { status: 200 }
        )
      await new DialogistProvisioningService({ fetchFn }).refresh()
      expect(authMock.updateProvisioningSnapshot).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'ready' }))
    }

    const installDialogistMcp = () => {
      new DialogistMcpServerSeeder().run(dbh.db)
      return dbh.db.select().from(mcpServerTable).all()[0].id
    }
    const agents = () => agentService.listAgents().agents
    const agentNames = () => agents().map((agent) => agent.name)
    const agentNamed = (name: string) => agents().find((agent) => agent.name === name)!

    it('adds one agent to an existing install, on the provisioned model and bound to the managed MCP server', async () => {
      new CherryAssistantSeeder().run(dbh.db)
      new CherrySupportSeeder().run(dbh.db)
      const builtinNames = agentNames()
      const mcpId = installDialogistMcp()

      await provision()

      expect(agentNames()).toEqual([...builtinNames, 'Агент Dialogist'])
      expect(agentNamed('Агент Dialogist')).toMatchObject({ model: 'dialogist::org-model-x', mcps: [mcpId] })
      for (const builtinName of builtinNames) {
        expect(agentNamed(builtinName).mcps).toEqual([])
      }
      const sessionAgentIds = dbh.db
        .select()
        .from(agentSessionTable)
        .all()
        .map((session) => session.agentId)
      expect(sessionAgentIds.filter((id) => id === agentNamed('Агент Dialogist').id)).toHaveLength(1)
    })

    it("leaves the user's Russian providers, their models and the agents on them as they were", async () => {
      // A preset provider is checked against the app edition, read from package.json otherwise.
      vi.stubEnv('CHERRY_EDITION', 'global')
      installDialogistMcp()
      dbh.db
        .insert(userProviderTable)
        .values({
          providerId: 'yandex',
          presetProviderId: 'yandex',
          name: 'Yandex AI Studio',
          apiKeys: [{ id: 'k1', key: 'invented-key', isEnabled: true }],
          providerSettings: { projectId: 'b1ginventedfolder' },
          isEnabled: true,
          orderKey: 'a5'
        })
        .run()
      dbh.db
        .insert(userModelTable)
        .values({
          id: 'yandex::yandexgpt/latest',
          providerId: 'yandex',
          modelId: 'yandexgpt/latest',
          name: 'yandexgpt/latest',
          capabilities: [],
          supportsStreaming: true,
          isEnabled: true,
          isHidden: false,
          orderKey: 'a0'
        })
        .run()
      await provision()
      const { id } = agentNamed('Агент Dialogist')
      agentService.updateAgent(id, { model: 'yandex::yandexgpt/latest' })
      const russianRows = () => ({
        providers: dbh.db.select().from(userProviderTable).where(eq(userProviderTable.providerId, 'yandex')).all(),
        models: dbh.db.select().from(userModelTable).where(eq(userModelTable.providerId, 'yandex')).all()
      })
      const before = russianRows()

      // The gateway renames its model, which repoints agents, then goes away.
      await provision({ ...GATEWAY, default_model: 'org-model-y' })
      await provision({ enabled: false, base_url: null, default_model: null })

      expect(russianRows()).toEqual(before)
      expect(agentService.getAgent(id)).toMatchObject({ model: 'yandex::yandexgpt/latest' })
    })

    it('does not duplicate the agent or overwrite what the user changed on later provisioning', async () => {
      installDialogistMcp()
      await provision()
      const { id } = agentNamed('Агент Dialogist')
      dbh.db.insert(userProviderTable).values({ providerId: 'openai', name: 'OpenAI', orderKey: 'a5' }).run()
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
      agentService.updateAgent(id, { name: 'Мой', instructions: 'Коротко.', model: 'openai::gpt-4o', mcps: [] })

      await provision()

      expect(agentNames()).toEqual(['Мой'])
      expect(agentService.getAgent(id)).toMatchObject({
        instructions: 'Коротко.',
        model: 'openai::gpt-4o',
        mcps: []
      })
    })

    it.each([
      ['still in the trash', false],
      ['purged from the trash', true]
    ])('does not recreate an agent the user deleted and that is %s', async (_case, purge) => {
      installDialogistMcp()
      await provision()
      const { id } = agentNamed('Агент Dialogist')
      agentService.deleteAgent(id)
      if (purge) agentService.deleteAgent(id, { permanent: true })

      await provision()

      expect(agents()).toEqual([])
      expect(dbh.db.select().from(agentTable).all()).toHaveLength(purge ? 0 : 1)
    })

    it('provisions without the managed MCP server and adds the agent once the server exists', async () => {
      await provision()

      expect(agents()).toEqual([])
      expect(
        dbh.db.select().from(userModelTable).where(eq(userModelTable.id, 'dialogist::org-model-x')).all()
      ).toHaveLength(1)

      const mcpId = installDialogistMcp()
      await provision()

      expect(agentNames()).toEqual(['Агент Dialogist'])
      expect(agentNamed('Агент Dialogist').mcps).toEqual([mcpId])
    })

    it.each([
      ['the gateway is disabled', { enabled: false, base_url: null, default_model: null }],
      ['the gateway reports no default model', { ...GATEWAY, default_model: null }]
    ])('creates no agent while %s, then creates it once a model is reported', async (_case, aiGateway) => {
      installDialogistMcp()

      await provision(aiGateway)
      expect(agents()).toEqual([])

      await provision()
      expect(agentNames()).toEqual(['Агент Dialogist'])
    })
  })
})
