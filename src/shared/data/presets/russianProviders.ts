/**
 * Russian AI providers the user connects with a key of their own; Dialogist manages none of them.
 * Connection details live in the provider registry; this holds what a registry entry cannot say.
 */

import type { Provider } from '@shared/data/types/provider'
import { matchesPreset } from '@shared/utils/provider'

/** In the order the provider list offers them. */
export const RUSSIAN_PROVIDER_PRESETS = ['yandex', 'mws', 'cloudru', 'neuraldeep', 'justai'] as const

export type RussianProviderPreset = (typeof RUSSIAN_PROVIDER_PRESETS)[number]

/** Presets whose key works only together with a cloud folder (Yandex) or a project (MWS). */
export type ProjectScopedPreset = Extract<RussianProviderPreset, 'yandex' | 'mws'>

type ProviderIdentity = Pick<Provider, 'id' | 'presetProviderId'>

export function getRussianProviderPreset(provider: ProviderIdentity): RussianProviderPreset | undefined {
  return RUSSIAN_PROVIDER_PRESETS.find((preset) => matchesPreset(provider, preset))
}

export function getProjectScopedPreset(provider: ProviderIdentity): ProjectScopedPreset | undefined {
  const preset = getRussianProviderPreset(provider)
  return preset === 'yandex' || preset === 'mws' ? preset : undefined
}

/** Puts the project into an address that asks for one; any other address is returned as it is. */
export function fillProjectInUrl(url: string, projectId: string | undefined): string {
  const project = projectId?.trim()
  return project ? url.replaceAll('{project}', encodeURIComponent(project)) : url
}
