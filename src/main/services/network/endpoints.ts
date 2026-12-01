import { RELEASE_HISTORY_URL } from '@main/services/AppUpdaterService'
import { resolveCherryCloudApiOrigin } from '@main/services/cherryCloud/CherryCloudService'
import { DIAGNOSTIC_UPLOAD_URL } from '@main/services/diagnostics'
import { ERA_LATEST_RELEASE_URL } from '@main/services/eraUpdate'
import { resolveRegistryBaseUrl } from '@main/services/ProviderRegistryUpdaterService'
import { getActiveBrand } from '@shared/utils/brand'

import type { NetworkEndpoint } from './types'

/** Built-in URLs use their owning services' resolution, including the updater's country detection. */
export async function builtinEndpoints(): Promise<readonly NetworkEndpoint[]> {
  const { id, features } = getActiveBrand()
  const cherry: NetworkEndpoint[] = features.cherryServices
    ? [
        { id: 'cloud', url: resolveCherryCloudApiOrigin() },
        { id: 'diagnostics', url: DIAGNOSTIC_UPLOAD_URL }
      ]
    : []
  return [
    { id: 'update', url: id === 'era' ? ERA_LATEST_RELEASE_URL : RELEASE_HISTORY_URL },
    { id: 'registry', url: `${await resolveRegistryBaseUrl()}/manifest.json` },
    ...cherry
  ]
}
