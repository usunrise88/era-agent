/**
 * What the Russian providers need on the wire beyond plain OpenAI chat completions: the folder
 * or project the user entered, and the parameter names each host documents.
 */

import { t } from '@main/i18n'
import {
  fillProjectInUrl,
  getProjectScopedPreset,
  getRussianProviderPreset
} from '@shared/data/presets/russianProviders'
import type { Provider } from '@shared/data/types/provider'
import { PROVIDER_SETUP_MARK } from '@shared/utils/failure'

import type { ProviderConfig } from '../types'
import { customFetch } from '../utils/customFetch'
import { tagYandexToolCallIds, toYandexRequestBody } from './yandex'

export function requireProjectId(provider: Provider): string {
  const projectId = provider.settings.projectId?.trim()
  if (projectId) return projectId
  const values = { provider: provider.name }
  const message =
    getProjectScopedPreset(provider) === 'mws'
      ? t('provider.project_required.mws', values)
      : t('provider.project_required.yandex', values)
  throw new Error(`${message} ${PROVIDER_SETUP_MARK}`)
}

type RequestBody = Record<string, unknown>

/** Cloud.ru and MWS document `max_completion_tokens` and do not list `max_tokens`. */
function toMaxCompletionTokens({ max_tokens, ...body }: RequestBody): RequestBody {
  return max_tokens === undefined ? body : { ...body, max_completion_tokens: max_tokens }
}

export function adaptRussianProviderConfig(
  config: ProviderConfig<'openai-compatible'>,
  provider: Provider
): ProviderConfig<'openai-compatible'> {
  const settings = config.providerSettings

  switch (getRussianProviderPreset(provider)) {
    case 'yandex': {
      const folderId = requireProjectId(provider)
      settings.headers = { ...settings.headers, 'OpenAI-Project': folderId }
      settings.transformRequestBody = toYandexRequestBody(folderId)
      settings.fetch = async (input, init) => tagYandexToolCallIds(await customFetch(input, init))
      break
    }
    case 'mws':
      settings.baseURL = fillProjectInUrl(settings.baseURL, requireProjectId(provider))
      // MWS's own LibreChat guide drops `stop`.
      settings.transformRequestBody = (body) => toMaxCompletionTokens({ ...body, stop: undefined })
      break
    case 'cloudru':
      settings.transformRequestBody = toMaxCompletionTokens
      break
  }

  return config
}
