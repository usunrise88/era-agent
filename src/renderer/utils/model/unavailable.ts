import { isDialogistProviderId } from '@shared/data/presets/dialogist'
import type { Model } from '@shared/data/types/model'
import { isUniqueModelId, parseUniqueModelId } from '@shared/data/types/model'
import type { Provider } from '@shared/data/types/provider'

/** Why a model the user already configured cannot be used. */
export type UnavailableModelReason = 'provider_disabled' | 'model_disabled' | 'model_missing'

/** Provider id inside a UniqueModelId; null for an empty or malformed id. */
export function providerIdOfModelId(uniqueModelId: string | null | undefined): string | null {
  if (!uniqueModelId || !isUniqueModelId(uniqueModelId)) return null
  try {
    return parseUniqueModelId(uniqueModelId).providerId
  } catch {
    return null
  }
}

export interface UnavailableModelInput {
  /** Model record the composer resolved; undefined when nothing resolved. */
  model: Model | undefined
  /** The id the composer tried; null means "none configured", undefined means "unknown". */
  modelId: string | null | undefined
  /** Providers known to the caller; a provider absent from the list stays undiagnosed. */
  providers: Provider[]
}

/**
 * Names the reason a configured model cannot be used, or undefined when the
 * composer simply has no model to explain. A disabled provider wins over the
 * model lookup because the gateway being off is what leaves the model unusable.
 */
export function resolveUnavailableModelReason({
  model,
  modelId,
  providers
}: UnavailableModelInput): UnavailableModelReason | undefined {
  if (!modelId) return undefined
  const providerId = providerIdOfModelId(modelId) ?? model?.providerId
  const provider = providerId ? providers.find((candidate) => candidate.id === providerId) : undefined
  if (provider?.isEnabled === false) return 'provider_disabled'
  if (!model) return 'model_missing'
  if (model.isEnabled === false) return 'model_disabled'
  return undefined
}

/**
 * Catalog key naming the cause. The gateway cause belongs to the managed
 * provider only: another vendor being off must not claim the organization's
 * AI Gateway is disabled.
 */
export function unavailableModelMessageKey(reason: UnavailableModelReason, providerId?: string | null): string {
  if (reason === 'provider_disabled') {
    return isDialogistProviderId(providerId ?? '')
      ? 'chat.model_unavailable.provider_disabled'
      : 'chat.model_unavailable.provider_off'
  }
  return reason === 'model_disabled' ? 'chat.model_unavailable.model_disabled' : 'chat.model_unavailable.model_missing'
}
