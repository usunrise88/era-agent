import type { ProviderReasoningFormat } from '../schemas/provider'

/**
 * Sends `reasoning_effort` only for an effort the user picked. Without an `off` mode nothing
 * is sent otherwise: hosts such as MWS refuse reasoning fields for models that do not reason.
 */
export const openAIEffortOnlyFormat: ProviderReasoningFormat = {
  type: 'openai-chat',
  wire: {
    effort: {
      operations: [{ target: 'reasoningEffort', value: { source: 'effort' } }],
      effortMap: { auto: 'medium' }
    }
  }
}
