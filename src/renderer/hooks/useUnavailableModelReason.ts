import { useEffect, useRef } from 'react'

import { usePreference } from '@data/hooks/usePreference'
import { loggerService } from '@logger'
import {
  providerIdOfModelId,
  resolveUnavailableModelReason,
  type UnavailableModelReason
} from '@renderer/utils/model/unavailable'
import type { Model } from '@shared/data/types/model'
import type { Provider } from '@shared/data/types/provider'

const logger = loggerService.withContext('useUnavailableModelReason')

export interface UseUnavailableModelReasonInput {
  /** Model record the composer resolved; undefined when nothing resolved. */
  model: Model | undefined
  /** True while the model lookup is still in flight — silence, not a cause. */
  modelPending: boolean
  /** Providers the caller already loaded; a provider absent from the list stays undiagnosed. */
  providers: Provider[]
  /** Id the composer tried; omitted falls back to `chat.default_model_id`. */
  modelId?: string | null
}

export interface UnavailableModelDiagnosis {
  reason: UnavailableModelReason
  /** Provider behind the failed model, for wording that depends on the vendor. */
  providerId: string | null
}

/**
 * Explains why the composer has no usable model, so it can name the cause instead
 * of asking the user to pick one they already configured. Logs each cause once.
 */
export function useUnavailableModelReason({
  model,
  modelPending,
  providers,
  modelId
}: UseUnavailableModelReasonInput): UnavailableModelDiagnosis | undefined {
  const [defaultModelId] = usePreference('chat.default_model_id')
  const requestedModelId = modelId === undefined ? (defaultModelId ?? null) : modelId
  const reason = modelPending
    ? undefined
    : resolveUnavailableModelReason({ model, modelId: requestedModelId, providers })
  const providerId = model?.providerId ?? providerIdOfModelId(requestedModelId)

  const loggedSignatureRef = useRef<string | null>(null)
  useEffect(() => {
    if (!reason) {
      loggedSignatureRef.current = null
      return
    }
    const signature = `${reason}:${requestedModelId}`
    if (loggedSignatureRef.current === signature) return
    loggedSignatureRef.current = signature
    const provider = providers.find((candidate) => candidate.id === providerId)
    logger.warn('Composer model is unavailable', {
      reason,
      defaultModelId,
      requestedModelId,
      modelFound: Boolean(model),
      providerId,
      providerEnabled: provider?.isEnabled,
      modelEnabled: model?.isEnabled
    })
  }, [defaultModelId, model, providerId, providers, reason, requestedModelId])

  return reason ? { reason, providerId } : undefined
}
