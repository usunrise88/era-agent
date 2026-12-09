import type { AgentChange } from '@earendil-works/pi-durable'

import { isDialogistProviderId } from '@shared/data/presets/dialogist'
import type { Model } from '@shared/data/types/model'

/** The window Durable's built-in compaction thresholds are sized for (16,384 reserved, 32,768 background). */
const DURABLE_DEFAULT_WINDOW = 131_072

/**
 * Compaction thresholds of a Dialogist model as the same shares of its window that Durable's defaults make
 * of 128K: an eighth kept free, background compaction a quarter of the window below that.
 */
export function dialogistCompaction(
  model: Pick<Model, 'providerId'>,
  native: { provider: string; id: string; contextWindow: number }
): Pick<AgentChange, 'compaction'> {
  if (!isDialogistProviderId(model.providerId) || native.contextWindow <= DURABLE_DEFAULT_WINDOW) return {}
  return {
    compaction: {
      modelOverrides: {
        [`${native.provider}/${native.id}`]: {
          reserveTokens: Math.round(native.contextWindow / 8),
          backgroundTokens: Math.round(native.contextWindow / 4)
        }
      }
    }
  }
}
