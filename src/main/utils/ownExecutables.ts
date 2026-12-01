import { readdirSync } from 'node:fs'

import { application } from '@application'
import { isPortable } from '@main/core/platform'
import { getActiveBrand } from '@shared/utils/brand'

/**
 * Executables an OS registration of this build may name. A portable update arrives as a new file beside
 * the old ones, so an earlier registration may name any release in the folder.
 */
export function listOwnExecutables(): string[] {
  if (!isPortable) return [process.execPath]
  const release = new RegExp(`^${getActiveBrand().productName.replaceAll(' ', '-')}-.*-portable\\.exe$`, 'i')
  const releases = readdirSync(application.getPath('app.portable_dir')).filter((file) => release.test(file))
  return [
    application.getPath('app.portable_executable'),
    ...releases.map((file) => application.getPath('app.portable_dir', file))
  ]
}
