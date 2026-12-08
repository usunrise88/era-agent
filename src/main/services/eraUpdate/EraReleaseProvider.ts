import { type CustomPublishOptions, newError } from 'builder-util-runtime'
import { type AppUpdater, Provider, type UpdateInfo } from 'electron-updater'
import { parseUpdateInfo, type ProviderRuntimeOptions, resolveFiles } from 'electron-updater/out/providers/Provider'

import { eraDownloadUrl, listEraReleases } from './releases'

type EraUpdateInfo = UpdateInfo & { tag: string }

type EraFeedOptions = CustomPublishOptions & { version?: string }

/**
 * electron-updater's GitHub provider reads pre-releases only from semver tags, and Era tags are
 * `era-vX.Y.Z`. This provider reads them itself: the newest release including pre-releases, or
 * exactly `version`. The stable channel stays on the built-in provider.
 */
class EraReleaseProvider extends Provider<UpdateInfo> {
  private readonly version?: string

  constructor(options: EraFeedOptions, _updater: AppUpdater, runtimeOptions: ProviderRuntimeOptions) {
    // GitHub serves assets from storage without multipart range requests.
    super({ ...runtimeOptions, isUseMultipleRangeRequest: false })
    this.version = options.version
  }

  async getLatestVersion(): Promise<EraUpdateInfo> {
    // `latest.yml` on Windows, `latest-linux.yml` on Linux: the files the built-in provider reads.
    const updateInfoFile = `${this.getDefaultChannelName()}.yml`
    const release = (await listEraReleases()).find(
      (candidate) =>
        candidate.updateInfoFiles.includes(updateInfoFile) && (!this.version || candidate.version === this.version)
    )
    if (!release) throw newError('No published versions on GitHub', 'ERR_UPDATER_NO_PUBLISHED_VERSIONS')

    const url = new URL(eraDownloadUrl(release.tag, updateInfoFile))
    const info = parseUpdateInfo(await this.httpRequest(url), updateInfoFile, url)
    return { ...info, tag: release.tag }
  }

  resolveFiles(updateInfo: UpdateInfo) {
    return resolveFiles(updateInfo, new URL(eraDownloadUrl((updateInfo as EraUpdateInfo).tag, '')))
  }
}

/** `setFeedURL` options for Era releases the built-in provider cannot reach. */
export function eraReleaseFeed(version?: string): EraFeedOptions {
  return { provider: 'custom', updateProvider: EraReleaseProvider, version }
}
