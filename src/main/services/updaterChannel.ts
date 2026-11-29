import { UpgradeChannel } from '@shared/data/preference/preferenceTypes'

/**
 * Era reads updates from GitHub releases, where electron-updater picks candidates with
 * `allowPrerelease` instead of Cherry's channel suffixes (`latest`, `rc`, `beta`).
 * Only the two pre-release channels opt in; a stable install never sees `-rc.N`.
 */
export function allowPrereleaseForChannel(channel: string): boolean {
  return channel !== UpgradeChannel.LATEST
}
