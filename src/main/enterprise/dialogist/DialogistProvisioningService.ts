import { and, eq, isNull, ne } from 'drizzle-orm'
import { net } from 'electron'

import { application } from '@application'
import { notifyDataApiDataChange } from '@data/dataApiDataChange'
import { assistantTable } from '@data/db/schemas/assistant'
import { preferenceTable } from '@data/db/schemas/preference'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { agentService } from '@data/services/AgentService'
import { agentSessionService } from '@data/services/AgentSessionService'
import { insertManyWithOrderKey, insertWithOrderKey } from '@data/services/utils/orderKey'
import { loggerService } from '@logger'
import { BaseService, Conditional, DependsOn, Injectable, Phase, ServicePhase, when } from '@main/core/lifecycle'
import { DEFAULT_MODEL_PREFERENCE_KEYS } from '@main/data/db/seeding/seeders/cherryaiDefaultModelSeeder'
import type { DataApiDataChangeEffect } from '@shared/data/api/types'
import { CHERRY_CLOUD_PROVIDER_ID, CHERRYAI_PROVIDER_ID } from '@shared/data/presets/cherryai'
import {
  DIALOGIST_CLIENT_ID,
  DIALOGIST_DEFAULT_CONTEXT_WINDOW,
  DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS,
  DIALOGIST_DEFAULT_MODEL_GROUP,
  DIALOGIST_DEFAULT_MODEL_ID,
  DIALOGIST_DEFAULT_MODEL_NAME,
  DIALOGIST_DEFAULT_UNIQUE_MODEL_ID,
  DIALOGIST_PROVIDER_ID,
  DIALOGIST_PROVIDER_NAME,
  resolveDialogistModelDisplayName,
  resolveDialogistModelGroup
} from '@shared/data/presets/dialogist'
import { createUniqueModelId, ENDPOINT_TYPE, type ModelCapability } from '@shared/data/types/model'
import {
  type DialogistAuthState,
  type DialogistProvisioning,
  dialogistProvisioningSchema
} from '@shared/ipc/schemas/dialogist'
import { getActiveBrand } from '@shared/utils/brand'
import { deriveModelGroupName } from '@shared/utils/model'

import type { DialogistAuthService, FetchLike } from './DialogistAuthService'
import { type ProvisionedDialogistAgent, provisionDialogistAgentsTx } from './provisionDialogistAgents'

const logger = loggerService.withContext('DialogistProvisioningService')
const PROVISIONING_TIMEOUT_MS = 30_000
const PRODUCT_SSO_PROBE_TIMEOUT_MS = 5_000

export interface DialogistProvisioningServiceDeps {
  fetchFn?: FetchLike
}

/**
 * Whether a stored default may be replaced by the id provisioning just reported.
 *
 * Dialogist ids count as replaceable unless they are the reported one: the gateway
 * can rename or retire a model between responses, and a preference left pointing at
 * a model the gateway no longer serves is exactly what makes chat report that no
 * model is selected. Any other provider's model stays the user's choice.
 */
function isReplaceableDefaultModelId(modelId: string | null | undefined, provisionedModelId: string | null): boolean {
  if (!modelId) return true
  if (modelId === provisionedModelId) return false
  if (modelId.startsWith(`${DIALOGIST_PROVIDER_ID}::`)) return true
  return modelId.startsWith(`${CHERRYAI_PROVIDER_ID}::`) || modelId.startsWith(`${CHERRY_CLOUD_PROVIDER_ID}::`)
}

@Injectable('DialogistProvisioningService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['DialogistAuthService'])
@Conditional(when(() => getActiveBrand().features.dialogistAuth, 'Dialogist auth feature'))
export class DialogistProvisioningService extends BaseService {
  private readonly fetchFn: FetchLike
  private refreshPromise: Promise<DialogistAuthState> | null = null

  constructor(deps: DialogistProvisioningServiceDeps = {}) {
    super()
    this.fetchFn = deps.fetchFn ?? ((input, init) => net.fetch(input as string | Request, init))
  }

  protected onInit(): void {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) return
    authService.setLoginSettledHook(async () => {
      await this.refresh()
    })

    this.registerDisposable(
      authService.onSessionChanged(({ signedIn, orgSwitched }) => {
        if (!signedIn) {
          this.disableDialogistProvider()
          return
        }
        if (orgSwitched) {
          void this.refresh().catch((error) => {
            logger.warn('Failed to refresh Dialogist provisioning after org switch', error as Error)
          })
        }
      })
    )

    if (authService.getState().phase === 'signed-in') {
      void this.refresh().catch((error) => {
        logger.warn('Startup Dialogist provisioning refresh failed', error as Error)
      })
    } else {
      this.ensureDialogistProviderScaffold(false, null)
    }
  }

  protected onStop(): void {
    this.refreshPromise = null
  }

  /** DialogistAuthService is @Conditional: `get()` rejects it, so resolve it optionally. */
  private authService(): DialogistAuthService {
    const service = application.getOptional('DialogistAuthService')
    if (!service) {
      throw new Error('Dialogist auth is not available in this build')
    }
    return service
  }

  /**
   * Products sign a person in through Dialogist ID when they expose `/dialogist.json`
   * with an issuer (Atlas and Forge both do). Opening such a product from the app reuses the
   * browser session created by the OIDC login, so no token ever travels in a URL. A product
   * that answers `{}` has SSO switched off server-side, and the user would land on its own
   * password form — that is what this probe reports before we open anything.
   */
  public async isProductSsoAvailable(productUrl: string): Promise<boolean> {
    try {
      const url = new URL('/dialogist.json', productUrl)
      const response = await this.fetchFn(url, { signal: AbortSignal.timeout(PRODUCT_SSO_PROBE_TIMEOUT_MS) })
      if (!response.ok) return false
      const body = (await response.json()) as { issuer?: unknown }
      return typeof body.issuer === 'string' && body.issuer.length > 0
    } catch {
      return false
    }
  }

  public refresh(): Promise<DialogistAuthState> {
    if (this.refreshPromise) {
      return this.refreshPromise
    }

    const promise = this.executeRefresh().finally(() => {
      if (this.refreshPromise === promise) {
        this.refreshPromise = null
      }
    })
    this.refreshPromise = promise
    return promise
  }

  private async executeRefresh(): Promise<DialogistAuthState> {
    const authService = this.authService()
    const state = authService.getState()
    if (state.phase !== 'signed-in') {
      return state
    }

    authService.updateProvisioningSnapshot({
      status: 'loading',
      error: null
    })

    try {
      const provisioning = await this.fetchProvisioning()
      const gatewayBaseUrl = provisioning.ai_gateway.base_url?.trim() ?? ''
      logger.info('Dialogist provisioning response received', {
        profileKeys: Object.keys(provisioning.profile),
        hasActiveOrg: Boolean(provisioning.profile.active_org),
        hasGateway: provisioning.ai_gateway.enabled && Boolean(gatewayBaseUrl),
        defaultModel: provisioning.ai_gateway.default_model ?? null,
        atlasEnabled: provisioning.atlas.enabled,
        hasMcp: provisioning.mcp.enabled
      })
      // Without a gateway base URL the provider stays disabled and chat fails with "Invalid URL".
      if (!gatewayBaseUrl) {
        logger.warn('Dialogist provisioning returned no AI gateway base URL', {
          aiGatewayEnabled: provisioning.ai_gateway.enabled
        })
      }
      this.syncLocalProviderAndDefaults(provisioning)

      const resolvedOrgId = provisioning.profile.active_org?.id ?? null
      authService.updateProvisioningSnapshot({
        status: 'ready',
        error: null,
        provisioning,
        lastSyncedAt: Date.now(),
        resolvedActiveOrgId: resolvedOrgId
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn('Dialogist provisioning failed', error as Error)
      authService.updateProvisioningSnapshot({
        status: 'error',
        error: message
      })
    }

    return authService.getState()
  }

  private async fetchProvisioning(): Promise<DialogistProvisioning> {
    const authService = this.authService()
    const issuerUrl = authService.getIssuerUrl()
    const activeOrgId = authService.getActiveOrgId()

    const url = new URL(`${issuerUrl}/api/v1/agent/provisioning`)
    if (activeOrgId) {
      url.searchParams.set('org', activeOrgId)
    }

    const send = async (forceRefresh: boolean) => {
      const accessToken = await authService.getAccessToken({ forceRefresh })
      if (!accessToken) {
        throw new Error('Dialogist ID session is not available')
      }
      return this.fetchFn(url.toString(), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Cache-Control': 'no-store'
        },
        signal: AbortSignal.timeout(PROVISIONING_TIMEOUT_MS)
      })
    }

    let response = await send(false)
    if (response.status === 401) {
      void response.body?.cancel?.().catch(() => undefined)
      response = await send(true)
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      throw new Error(`Dialogist provisioning failed (${response.status}): ${body || response.statusText}`)
    }

    const json = (await response.json()) as unknown
    return dialogistProvisioningSchema.parse(json)
  }

  private ensureDialogistProviderScaffold(enabled: boolean, baseUrl: string | null): void {
    try {
      const dbService = application.get('DbService')
      const preferenceService = application.get('PreferenceService')
      const updatedAssistantIds: string[] = []
      const preferenceKeysToSwitch: Array<(typeof DEFAULT_MODEL_PREFERENCE_KEYS)[number]> = []
      let providerChanged = false
      let modelChanged = false

      dbService.withWriteTx((tx) => {
        const [existing] = tx
          .select({ providerId: userProviderTable.providerId })
          .from(userProviderTable)
          .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
          .limit(1)
          .all()

        if (!existing) {
          insertWithOrderKey(
            tx,
            userProviderTable,
            {
              providerId: DIALOGIST_PROVIDER_ID,
              presetProviderId: DIALOGIST_PROVIDER_ID,
              name: DIALOGIST_PROVIDER_NAME,
              endpointConfigs: baseUrl
                ? {
                    [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: { baseUrl }
                  }
                : null,
              defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
              apiKeys: [],
              authConfig: { type: 'oauth', clientId: DIALOGIST_CLIENT_ID },
              providerSettings: null,
              isEnabled: enabled
            },
            { pkColumn: userProviderTable.providerId, position: 'first' }
          )
          providerChanged = true
        }

        const [existingModel] = tx
          .select({ id: userModelTable.id })
          .from(userModelTable)
          .where(eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID))
          .limit(1)
          .all()

        if (!existingModel) {
          insertManyWithOrderKey(
            tx,
            userModelTable,
            [
              {
                id: DIALOGIST_DEFAULT_UNIQUE_MODEL_ID,
                providerId: DIALOGIST_PROVIDER_ID,
                modelId: DIALOGIST_DEFAULT_MODEL_ID,
                presetModelId: null,
                name: DIALOGIST_DEFAULT_MODEL_NAME,
                description: null,
                group: DIALOGIST_DEFAULT_MODEL_GROUP,
                capabilities: [] as ModelCapability[],
                inputModalities: null,
                outputModalities: null,
                endpointTypes: [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS],
                contextWindow: DIALOGIST_DEFAULT_CONTEXT_WINDOW,
                maxInputTokens: null,
                maxOutputTokens: DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS,
                supportsStreaming: true,
                reasoning: null,
                parameters: null,
                pricing: null,
                isEnabled: true,
                isHidden: false,
                isDeprecated: false,
                notes: null
              }
            ],
            { pkColumn: userModelTable.id, scope: eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID) }
          )
          modelChanged = true
        }

        const assistants = tx
          .select({ id: assistantTable.id, modelId: assistantTable.modelId })
          .from(assistantTable)
          .where(isNull(assistantTable.deletedAt))
          .all()

        for (const assistant of assistants) {
          if (isReplaceableDefaultModelId(assistant.modelId, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)) {
            tx.update(assistantTable)
              .set({ modelId: DIALOGIST_DEFAULT_UNIQUE_MODEL_ID })
              .where(eq(assistantTable.id, assistant.id))
              .run()
            updatedAssistantIds.push(assistant.id)
          }
        }

        for (const key of DEFAULT_MODEL_PREFERENCE_KEYS) {
          const [prefRow] = tx
            .select({ value: preferenceTable.value })
            .from(preferenceTable)
            .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, key)))
            .limit(1)
            .all()

          const currentValue =
            typeof prefRow?.value === 'string'
              ? prefRow.value
              : typeof preferenceService.get(key) === 'string'
                ? (preferenceService.get(key) as string)
                : ''
          if (isReplaceableDefaultModelId(currentValue, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)) {
            preferenceKeysToSwitch.push(key)
          }
        }
      })

      if (preferenceKeysToSwitch.length > 0) {
        const updates: Record<string, string> = {}
        for (const key of preferenceKeysToSwitch) {
          updates[key] = DIALOGIST_DEFAULT_UNIQUE_MODEL_ID
        }
        void preferenceService.setMultiple(updates).catch((error) => {
          logger.warn('Failed to switch legacy default model preferences to Dialogist', error as Error)
        })
      }

      const effects: DataApiDataChangeEffect[] = []
      if (providerChanged) {
        effects.push({ endpoint: '/providers', kind: 'membership', entityIds: [DIALOGIST_PROVIDER_ID] })
      }
      if (modelChanged) {
        effects.push({ endpoint: '/models', kind: 'membership' })
      }
      if (updatedAssistantIds.length > 0) {
        effects.push({ endpoint: '/assistants', kind: 'projection', entityIds: updatedAssistantIds })
      }
      if (effects.length > 0) {
        notifyDataApiDataChange(effects)
      }
    } catch (error) {
      logger.warn('Failed to ensure Dialogist provider scaffold', error as Error)
    }
  }

  private disableDialogistProvider(): void {
    try {
      const dbService = application.get('DbService')
      let changed = false
      dbService.withWriteTx((tx) => {
        const [existing] = tx
          .select({ providerId: userProviderTable.providerId, isEnabled: userProviderTable.isEnabled })
          .from(userProviderTable)
          .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
          .limit(1)
          .all()

        if (existing && existing.isEnabled) {
          tx.update(userProviderTable)
            .set({ isEnabled: false, apiKeys: [] })
            .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
            .run()
          changed = true
        }
      })

      if (changed) {
        notifyDataApiDataChange([{ endpoint: '/providers', kind: 'membership', entityIds: [DIALOGIST_PROVIDER_ID] }])
      }
    } catch (error) {
      logger.warn('Failed to disable Dialogist provider on sign-out', error as Error)
    }
  }

  public syncLocalProviderAndDefaults(provisioning: DialogistProvisioning): void {
    const dbService = application.get('DbService')
    const preferenceService = application.get('PreferenceService')
    const baseUrl = provisioning.ai_gateway.base_url?.trim() || null
    const gatewayEnabled = Boolean(provisioning.ai_gateway.enabled && baseUrl)
    const defaultModelName = provisioning.ai_gateway.default_model?.trim() || null
    const contextWindow = provisioning.ai_gateway.context_window ?? DIALOGIST_DEFAULT_CONTEXT_WINDOW
    const maxOutputTokens = provisioning.ai_gateway.max_output_tokens ?? DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS

    const updatedAssistantIds: string[] = []
    const preferenceKeysToSwitch: Array<(typeof DEFAULT_MODEL_PREFERENCE_KEYS)[number]> = []
    let defaultUniqueModelId: string | null = null
    let providerIsEnabled: boolean | null = null
    let modelIsEnabled: boolean | null = null
    let updatedAgentIds: string[] = []
    let createdAgents: ProvisionedDialogistAgent[] = []

    dbService.withWriteTx((tx) => {
      const [existingProvider] = tx
        .select()
        .from(userProviderTable)
        .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
        .limit(1)
        .all()

      const nextEndpointConfigs = baseUrl
        ? {
            ...existingProvider?.endpointConfigs,
            [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: {
              ...existingProvider?.endpointConfigs?.[ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS],
              baseUrl
            }
          }
        : (existingProvider?.endpointConfigs ?? null)

      if (!existingProvider) {
        insertWithOrderKey(
          tx,
          userProviderTable,
          {
            providerId: DIALOGIST_PROVIDER_ID,
            presetProviderId: DIALOGIST_PROVIDER_ID,
            name: DIALOGIST_PROVIDER_NAME,
            endpointConfigs: nextEndpointConfigs,
            defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
            apiKeys: [],
            authConfig: { type: 'oauth', clientId: DIALOGIST_CLIENT_ID },
            providerSettings: null,
            isEnabled: gatewayEnabled
          },
          { pkColumn: userProviderTable.providerId, position: 'first' }
        )
      } else {
        tx.update(userProviderTable)
          .set({
            name: DIALOGIST_PROVIDER_NAME,
            endpointConfigs: nextEndpointConfigs,
            defaultChatEndpoint: existingProvider.defaultChatEndpoint ?? ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
            // Enforce zero secrets in SQLite user_provider.
            apiKeys: [],
            authConfig: { type: 'oauth', clientId: DIALOGIST_CLIENT_ID },
            isEnabled: gatewayEnabled
          })
          .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
          .run()
      }

      if (gatewayEnabled && defaultModelName) {
        const uniqueModelId = createUniqueModelId(DIALOGIST_PROVIDER_ID, defaultModelName)
        defaultUniqueModelId = uniqueModelId

        const [existingModel] = tx
          .select()
          .from(userModelTable)
          .where(
            and(eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID), eq(userModelTable.modelId, defaultModelName))
          )
          .limit(1)
          .all()

        if (!existingModel) {
          insertManyWithOrderKey(
            tx,
            userModelTable,
            [
              {
                id: uniqueModelId,
                providerId: DIALOGIST_PROVIDER_ID,
                modelId: defaultModelName,
                presetModelId: null,
                name: resolveDialogistModelDisplayName(defaultModelName),
                description: null,
                group: resolveDialogistModelGroup(
                  defaultModelName,
                  deriveModelGroupName(defaultModelName) ?? DIALOGIST_PROVIDER_NAME
                ),
                capabilities: [] as ModelCapability[],
                inputModalities: null,
                outputModalities: null,
                endpointTypes: [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS],
                contextWindow,
                maxInputTokens: null,
                maxOutputTokens,
                supportsStreaming: true,
                reasoning: null,
                parameters: null,
                pricing: null,
                isEnabled: true,
                isHidden: false,
                isDeprecated: false,
                notes: null
              }
            ],
            { pkColumn: userModelTable.id, scope: eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID) }
          )
        } else {
          tx.update(userModelTable)
            .set({
              // Repair a row written before the alias had a display name, so installed
              // users stop seeing the raw gateway id.
              name: resolveDialogistModelDisplayName(defaultModelName),
              group: resolveDialogistModelGroup(
                defaultModelName,
                existingModel.group ?? deriveModelGroupName(defaultModelName) ?? DIALOGIST_PROVIDER_NAME
              ),
              contextWindow,
              maxOutputTokens,
              isEnabled: true
            })
            .where(eq(userModelTable.id, existingModel.id))
            .run()
        }

        // Hide a Dialogist row the gateway no longer reports so the list offers one
        // default. `isHidden` keeps the row for message history's FK, unlike a delete.
        const retired = and(eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID), ne(userModelTable.id, uniqueModelId))
        const retiredIds = tx
          .select({ id: userModelTable.id })
          .from(userModelTable)
          .where(retired)
          .all()
          .map((row) => row.id)
        tx.update(userModelTable).set({ isHidden: true }).where(retired).run()

        // Agents point at their model by row id, so the assistants migration below never
        // reaches them: a seeded `dialogist::qwen-3.8-27b` kept chat asking for a model.
        updatedAgentIds = agentService.repointAgentModelsTx(tx, retiredIds, uniqueModelId, { fillEmpty: true })
        createdAgents = provisionDialogistAgentsTx(tx, uniqueModelId)

        const assistants = tx
          .select({ id: assistantTable.id, modelId: assistantTable.modelId })
          .from(assistantTable)
          .where(isNull(assistantTable.deletedAt))
          .all()

        for (const assistant of assistants) {
          if (isReplaceableDefaultModelId(assistant.modelId, uniqueModelId)) {
            tx.update(assistantTable).set({ modelId: uniqueModelId }).where(eq(assistantTable.id, assistant.id)).run()
            updatedAssistantIds.push(assistant.id)
          }
        }

        for (const key of DEFAULT_MODEL_PREFERENCE_KEYS) {
          const [prefRow] = tx
            .select({ value: preferenceTable.value })
            .from(preferenceTable)
            .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, key)))
            .limit(1)
            .all()

          const currentValue =
            typeof prefRow?.value === 'string'
              ? prefRow.value
              : typeof preferenceService.get(key) === 'string'
                ? (preferenceService.get(key) as string)
                : ''
          if (isReplaceableDefaultModelId(currentValue, uniqueModelId)) {
            preferenceKeysToSwitch.push(key)
          }
        }
      }

      const [persistedProvider] = tx
        .select({ isEnabled: userProviderTable.isEnabled })
        .from(userProviderTable)
        .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
        .limit(1)
        .all()
      providerIsEnabled = persistedProvider?.isEnabled ?? null

      if (defaultModelName) {
        const [persistedModel] = tx
          .select({ isEnabled: userModelTable.isEnabled })
          .from(userModelTable)
          .where(
            and(eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID), eq(userModelTable.modelId, defaultModelName))
          )
          .limit(1)
          .all()
        modelIsEnabled = persistedModel?.isEnabled ?? null
      }
    })

    // The pending switch has not resolved yet, so report the value chat will read next.
    const effectivePreferenceId = (key: (typeof DEFAULT_MODEL_PREFERENCE_KEYS)[number]) =>
      preferenceKeysToSwitch.includes(key) ? defaultUniqueModelId : (preferenceService.get(key) as string)

    logger.info('Dialogist provider and defaults synced', {
      providerId: DIALOGIST_PROVIDER_ID,
      providerIsEnabled,
      uniqueModelId: defaultUniqueModelId,
      modelIsEnabled,
      defaultModelId: effectivePreferenceId('chat.default_model_id'),
      quickModelId: effectivePreferenceId('feature.quick_assistant.model_id'),
      translateModelId: effectivePreferenceId('feature.translate.model_id')
    })

    if (defaultUniqueModelId && preferenceKeysToSwitch.length > 0) {
      const updates: Record<string, string> = {}
      for (const key of preferenceKeysToSwitch) {
        updates[key] = defaultUniqueModelId
      }
      void preferenceService.setMultiple(updates).catch((error) => {
        logger.warn('Failed to update default model preferences for Dialogist', error as Error)
      })
    }

    const effects: DataApiDataChangeEffect[] = [
      { endpoint: '/providers', kind: 'membership', entityIds: [DIALOGIST_PROVIDER_ID] },
      { endpoint: '/models', kind: 'membership' }
    ]
    if (updatedAssistantIds.length > 0) {
      effects.push({ endpoint: '/assistants', kind: 'projection', entityIds: updatedAssistantIds })
    }
    if (updatedAgentIds.length > 0) {
      effects.push({ endpoint: '/agents', kind: 'projection', entityIds: updatedAgentIds })
    }
    notifyDataApiDataChange(effects)

    for (const { agent } of createdAgents) {
      agentService.emitAgentCreated(agent)
    }
    agentSessionService.notifyReadModelChange(
      createdAgents.map(({ sessionId }) => sessionId),
      'membership'
    )
  }
}
