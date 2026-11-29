// Curated public surface for the renderer model helpers.
// Named re-exports only (no `export *`) per naming-conventions §5.

export { getModelLogoRef } from './logo'
export {
  canModelUseAssistantWebSearch,
  hasModelBuiltinWebSearch,
  reconcileReasoningEffortForModel,
  reconcileWebSearchForModel,
  resolveReasoningEffortForModel
} from './reconcile'
export { readDefaultModel, readQuickModel, readTranslateModel } from './resolve'
export {
  providerIdOfModelId,
  resolveUnavailableModelReason,
  unavailableModelMessageKey,
  type UnavailableModelReason
} from './unavailable'
export { getSearchMatchScore } from './search'
export { isOpenAIWebSearchModel } from './websearch'
