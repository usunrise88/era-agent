import { and, eq } from 'drizzle-orm'

import { ENDPOINT_TYPE } from '@cherrystudio/provider-registry'
import { preferenceTable } from '@data/db/schemas/preference'
import type { InsertUserModelRow } from '@data/db/schemas/userModel'
import { userModelTable } from '@data/db/schemas/userModel'
import type { InsertUserProviderRow } from '@data/db/schemas/userProvider'
import { providerService } from '@data/services/ProviderService'
import { insertManyWithOrderKey } from '@data/services/utils/orderKey'
import { loggerService } from '@logger'
import {
  CHERRY_CLOUD_PROVIDER_ID,
  CHERRYAI_API_BASE_URL,
  CHERRYAI_DEFAULT_MODEL_GROUP,
  CHERRYAI_DEFAULT_MODEL_ID,
  CHERRYAI_DEFAULT_MODEL_NAME,
  CHERRYAI_DEFAULT_UNIQUE_MODEL_ID,
  CHERRYAI_PROVIDER_ID,
  CHERRYAI_PROVIDER_NAME
} from '@shared/data/presets/cherryai'
import {
  DIALOGIST_CLIENT_ID,
  DIALOGIST_DEFAULT_CONTEXT_WINDOW,
  DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS,
  DIALOGIST_DEFAULT_MODEL_ID,
  DIALOGIST_DEFAULT_UNIQUE_MODEL_ID,
  DIALOGIST_PROVIDER_ID,
  DIALOGIST_PROVIDER_NAME,
  findDialogistModelPreset,
  resolveDialogistModelDisplayName,
  resolveDialogistModelGroup
} from '@shared/data/presets/dialogist'
import {
  createUniqueModelId,
  ENDPOINT_TYPE as MODEL_ENDPOINT_TYPE,
  type ModelCapability
} from '@shared/data/types/model'
import { getActiveBrand } from '@shared/utils/brand'
import { deriveModelGroupName } from '@shared/utils/model'

import type { DbType, ISeeder } from '../../types'
import { hashObject } from '../hashObject'

const logger = loggerService.withContext('CherryAiDefaultModelSeeder')

const DEFAULT_MODEL_PREFERENCE_SCOPE = 'default' as const
export const DEFAULT_MODEL_PREFERENCE_KEYS = [
  'chat.default_model_id',
  'feature.quick_assistant.model_id',
  'feature.translate.model_id'
] as const

type TxLike = Pick<DbType, 'select' | 'insert' | 'update'>
type ManagedCherryProviderRow = Omit<InsertUserProviderRow, 'orderKey'>
type CherryAiDefaultModelRow = Omit<InsertUserModelRow, 'orderKey'>
type DefaultModelPreferenceRow = {
  scope: typeof DEFAULT_MODEL_PREFERENCE_SCOPE
  key: (typeof DEFAULT_MODEL_PREFERENCE_KEYS)[number]
  value: string
}

function createDialogistDefaultProviderRow(): ManagedCherryProviderRow {
  return {
    providerId: DIALOGIST_PROVIDER_ID,
    presetProviderId: DIALOGIST_PROVIDER_ID,
    name: DIALOGIST_PROVIDER_NAME,
    endpointConfigs: null,
    defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
    authConfig: { type: 'oauth', clientId: DIALOGIST_CLIENT_ID },
    providerSettings: null,
    isEnabled: false
  }
}

/** A model Era has a preset for inherits it through null columns; any other gateway model owns its row. */
export function createDialogistModelRow(
  modelId: string,
  contextWindow: number = DIALOGIST_DEFAULT_CONTEXT_WINDOW,
  maxOutputTokens: number = DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS
): CherryAiDefaultModelRow {
  const hasPreset = findDialogistModelPreset(modelId) !== null
  return {
    id: createUniqueModelId(DIALOGIST_PROVIDER_ID, modelId),
    providerId: DIALOGIST_PROVIDER_ID,
    modelId,
    presetModelId: hasPreset ? modelId : null,
    name: resolveDialogistModelDisplayName(modelId),
    description: null,
    group: resolveDialogistModelGroup(modelId, deriveModelGroupName(modelId) ?? DIALOGIST_PROVIDER_NAME),
    capabilities: hasPreset ? null : ([] as ModelCapability[]),
    inputModalities: null,
    outputModalities: null,
    endpointTypes: [MODEL_ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS],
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
}

function createCherryAiProviderRow(): ManagedCherryProviderRow {
  return {
    providerId: CHERRYAI_PROVIDER_ID,
    presetProviderId: CHERRYAI_PROVIDER_ID,
    name: CHERRYAI_PROVIDER_NAME,
    endpointConfigs: {
      [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: {
        baseUrl: CHERRYAI_API_BASE_URL
      }
    },
    defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
    authConfig: null,
    providerSettings: null,
    isEnabled: true
  }
}

function createCherryCloudProviderRow(): ManagedCherryProviderRow {
  return {
    providerId: CHERRY_CLOUD_PROVIDER_ID,
    presetProviderId: CHERRYAI_PROVIDER_ID,
    name: CHERRYAI_PROVIDER_NAME,
    endpointConfigs: null,
    defaultChatEndpoint: ENDPOINT_TYPE.ANTHROPIC_MESSAGES,
    authConfig: null,
    providerSettings: null,
    isEnabled: true
  }
}

function createCherryAiDefaultModelRow(): CherryAiDefaultModelRow {
  return {
    id: CHERRYAI_DEFAULT_UNIQUE_MODEL_ID,
    providerId: CHERRYAI_PROVIDER_ID,
    modelId: CHERRYAI_DEFAULT_MODEL_ID,
    presetModelId: null,
    name: CHERRYAI_DEFAULT_MODEL_NAME,
    description: null,
    group: CHERRYAI_DEFAULT_MODEL_GROUP,
    capabilities: [] as ModelCapability[],
    inputModalities: null,
    outputModalities: null,
    endpointTypes: null,
    contextWindow: null,
    maxInputTokens: null,
    maxOutputTokens: null,
    supportsStreaming: true,
    reasoning: null,
    parameters: null,
    pricing: null,
    isEnabled: true,
    isHidden: false,
    isDeprecated: false,
    notes: null
  }
}

// Exported solely for v1->v2 migration reuse; make private when migration support is dropped.
export function ensureCherryAiDefaultProviderAndModelTx(tx: TxLike): void {
  const insertedProviderCount = providerService.batchUpsertTx(tx, [createCherryAiProviderRow()])
  if (insertedProviderCount > 0) {
    logger.warn('Self-healed missing CherryAI default provider', { providerId: CHERRYAI_PROVIDER_ID })
  }

  const insertedCloudProviderCount = providerService.batchUpsertTx(tx, [createCherryCloudProviderRow()])
  if (insertedCloudProviderCount > 0) {
    logger.warn('Self-healed missing Cherry Cloud provider', { providerId: CHERRY_CLOUD_PROVIDER_ID })
  }

  const [existing] = tx
    .select({ id: userModelTable.id })
    .from(userModelTable)
    .where(eq(userModelTable.id, CHERRYAI_DEFAULT_UNIQUE_MODEL_ID))
    .limit(1)
    .all()

  if (existing) return

  logger.warn('Self-healed missing CherryAI default model', { modelId: CHERRYAI_DEFAULT_UNIQUE_MODEL_ID })
  insertManyWithOrderKey(tx, userModelTable, [createCherryAiDefaultModelRow()], {
    pkColumn: userModelTable.id,
    scope: eq(userModelTable.providerId, CHERRYAI_PROVIDER_ID)
  })
}

function createDefaultModelPreferenceRows(defaultUniqueModelId: string): DefaultModelPreferenceRow[] {
  return DEFAULT_MODEL_PREFERENCE_KEYS.map((key) => ({
    scope: DEFAULT_MODEL_PREFERENCE_SCOPE,
    key,
    value: defaultUniqueModelId
  }))
}

function ensureDefaultModelPreferencesTx(tx: TxLike, defaultUniqueModelId: string): void {
  for (const { scope, key, value } of createDefaultModelPreferenceRows(defaultUniqueModelId)) {
    const [existing] = tx
      .select({ value: preferenceTable.value })
      .from(preferenceTable)
      .where(and(eq(preferenceTable.scope, scope), eq(preferenceTable.key, key)))
      .limit(1)
      .all()

    if (!existing) {
      logger.warn('Self-healed missing default model preference', { key, value })
      tx.insert(preferenceTable)
        .values({
          scope,
          key,
          value
        })
        .run()
    }
  }
}

function ensureDialogistDefaultProviderAndModelTx(tx: TxLike): void {
  providerService.batchUpsertTx(tx, [createDialogistDefaultProviderRow()])

  const [existing] = tx
    .select({ id: userModelTable.id })
    .from(userModelTable)
    .where(eq(userModelTable.id, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID))
    .limit(1)
    .all()

  if (existing) return

  insertManyWithOrderKey(tx, userModelTable, [createDialogistModelRow(DIALOGIST_DEFAULT_MODEL_ID)], {
    pkColumn: userModelTable.id,
    scope: eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID)
  })
}

function ensureCherryAiDefaultModelSetupTx(tx: TxLike): void {
  if (getActiveBrand().features.dialogistAuth) {
    ensureDialogistDefaultProviderAndModelTx(tx)
    ensureDefaultModelPreferencesTx(tx, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)
    return
  }

  ensureCherryAiDefaultProviderAndModelTx(tx)
  ensureDefaultModelPreferencesTx(tx, CHERRYAI_DEFAULT_UNIQUE_MODEL_ID)
}

export class CherryAiDefaultModelSeeder implements ISeeder {
  readonly name = 'cherryaiDefaultModel'
  readonly description = 'Ensure default providers, default model, and default model preferences'
  readonly version: string

  constructor() {
    const useDialogist = getActiveBrand().features.dialogistAuth
    this.version = hashObject(
      useDialogist
        ? {
            provider: createDialogistDefaultProviderRow(),
            model: createDialogistModelRow(DIALOGIST_DEFAULT_MODEL_ID),
            preferences: createDefaultModelPreferenceRows(DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)
          }
        : {
            provider: createCherryAiProviderRow(),
            cloudProvider: createCherryCloudProviderRow(),
            model: createCherryAiDefaultModelRow(),
            preferences: createDefaultModelPreferenceRows(CHERRYAI_DEFAULT_UNIQUE_MODEL_ID)
          }
    )
  }

  run(db: DbType): void {
    db.transaction((tx) => ensureCherryAiDefaultModelSetupTx(tx))
  }
}
