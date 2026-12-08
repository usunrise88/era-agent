import { existsSync } from 'node:fs'
import path from 'node:path'

import type { ProgressInfo, UpdateInfo } from 'builder-util-runtime'
import { CancellationError, CancellationToken, HttpError } from 'builder-util-runtime'
import { eq } from 'drizzle-orm'
import { app, net } from 'electron'
import type { Logger, NsisUpdater, UpdateCheckResult } from 'electron-updater'
import { AppUpdater, autoUpdater } from 'electron-updater'
import semver from 'semver'

import { application } from '@application'
import { appStateTable } from '@data/db/schemas/appState'
import { loggerService } from '@logger'
import { computeBackoff } from '@main/core/job/runtime/backoff'
import { BaseService, DependsOn, Injectable, Phase, ServicePhase } from '@main/core/lifecycle'
import { logFailure } from '@main/core/logger/logFailure'
import { isMacElectronBridgePackage } from '@main/core/macElectronBridge'
import { isLinux, isWin } from '@main/core/platform'
import { WindowType } from '@main/core/window/types'
import { getAppLanguage, t } from '@main/i18n'
import { downloadPortable, ERA_UPDATE_FEED, eraReleaseFeed, listEraReleases } from '@main/services/eraUpdate'
import { regionService } from '@main/services/RegionService'
import { allowPrereleaseForChannel } from '@main/services/updaterChannel'
import { getAppEdition } from '@main/utils/appEdition'
import { generateUserAgent, getClientId } from '@main/utils/systemInfo'
import type { RetryPolicy } from '@shared/data/api/schemas/jobs'
import { UpgradeChannel } from '@shared/data/preference/preferenceTypes'
import { appUpdateErrorCodes } from '@shared/ipc/errors/appUpdate'
import { IpcError, IpcErrorCode } from '@shared/ipc/errors/IpcError'
import type { AppUpdaterNotAvailablePayload } from '@shared/ipc/schemas/app'
import type { OutputFor } from '@shared/ipc/types'
import type { AppEdition } from '@shared/types/appEdition'
import type { FailureFacts } from '@shared/types/errorReporting'
import { ERA_OWN_FOLDERS_SINCE, getActiveBrand } from '@shared/utils/brand'
import { APP_NAME } from '@shared/utils/constants'
import { isCancellation } from '@shared/utils/errorReporting'
import {
  hasMultiLanguageReleaseNotes,
  isStableReleaseVersion,
  localizeReleaseNotes,
  mergeReleaseHistory,
  parseReleaseHistory,
  type ReleaseNotesEntry,
  summarizeReleaseNotes
} from '@shared/utils/releaseNotes'

const logger = loggerService.withContext('AppUpdaterService')

export function classifyUpdateFailure(error: unknown): FailureFacts {
  if (error instanceof CancellationError || isCancellation(error)) {
    return { source: 'environment', kind: 'expected', reason: 'cancelled', outcome: 'cancelled' }
  }
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  if (error instanceof HttpError && ![401, 403, 408, 429].includes(error.statusCode) && !error.isServerError()) {
    return { source: 'application', kind: 'reliability', reason: 'update_feed_invalid', outcome: 'failed' }
  }
  if (
    error instanceof HttpError ||
    (typeof code === 'string' &&
      [
        'ENOTFOUND',
        'EAI_AGAIN',
        'ECONNREFUSED',
        'ECONNRESET',
        'ETIMEDOUT',
        'ENETUNREACH',
        'EHOSTUNREACH',
        'EACCES',
        'EPERM',
        'ENOSPC'
      ].includes(code))
  ) {
    return { source: 'environment', kind: 'expected', reason: 'update_unavailable', outcome: 'failed' }
  }
  if (typeof code === 'string' && (code.startsWith('ERR_UPDATER_') || code === 'ERR_CHECKSUM_MISMATCH')) {
    return { source: 'application', kind: 'reliability', reason: 'update_package_invalid', outcome: 'failed' }
  }
  return {
    source: 'application',
    kind:
      error instanceof TypeError || error instanceof ReferenceError || error instanceof SyntaxError
        ? 'defect'
        : 'unknown',
    reason: 'update_failed',
    outcome: 'failed'
  }
}

type ReleaseRegion = 'cn' | 'global'

export const RELEASE_HISTORY_URL = 'https://releases.cherry-ai.com/release-history.json'
const RELEASE_HISTORY_TIMEOUT_MS = 10_000
const RELEASE_HISTORY_MAX_BYTES = 1024 * 1024

function getEditionUpdateChannel(channel: UpgradeChannel, edition: AppEdition): string {
  return edition === 'cn' ? `${channel}-cn` : channel
}

const isEraBuild = () => getActiveBrand().id === 'era'

// electron-updater adds its own per-install UUID to every request; GitHub has no use for it.
const ANONYMOUS_STAGING_ID = '00000000-0000-0000-0000-000000000000'

function toDownloadError(error: unknown): IpcError {
  if (error instanceof IpcError) return error
  if (error instanceof CancellationError) return new IpcError(appUpdateErrorCodes.CANCELLED)
  const message = error instanceof Error ? error.message : String(error)
  const code = (error as { code?: unknown } | null)?.code
  return new IpcError(
    code === 'ERR_CHECKSUM_MISMATCH' ? appUpdateErrorCodes.CHECKSUM_MISMATCH : appUpdateErrorCodes.DOWNLOAD_FAILED,
    message
  )
}

function getUpdateHeaders({ region, edition }: { region: ReleaseRegion; edition: AppEdition }): Record<string, string> {
  // Era asks GitHub, which needs none of Cherry's client, region or edition fields.
  if (isEraBuild()) {
    return {
      'User-Agent': generateUserAgent(),
      'Cache-Control': 'no-cache',
      'x-user-staging-id': ANONYMOUS_STAGING_ID
    }
  }
  return {
    'User-Agent': generateUserAgent(),
    'Cache-Control': 'no-cache',
    'Client-Id': getClientId(),
    'App-Name': APP_NAME,
    'App-Version': `v${app.getVersion()}`,
    OS: process.platform,
    'X-Edition': edition,
    'X-Region': region
  }
}

class ReleaseNotesUpdater extends AppUpdater {
  constructor() {
    super(undefined)
  }

  protected doDownloadUpdate(): Promise<string[]> {
    return Promise.reject(new Error('Release-notes updater cannot download updates'))
  }

  quitAndInstall(): never {
    throw new Error('Release-notes updater cannot install updates')
  }
}

// Auto update-check scheduling. The cadence lives in the main process (this
// service), not the renderer, so it survives window close and runs exactly
// once regardless of how many windows are open.
const AUTO_UPDATE_SCHEDULE_ID = 'app-updater:auto-check'
// Base interval between automatic checks.
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
// ± ratio of random jitter applied per cycle, so clients that launched around
// the same time don't all hit the update server on the same beat.
const CHECK_JITTER_RATIO = 0.15
// Short delay before the first check after startup, letting boot I/O settle.
const INITIAL_CHECK_DELAY_MS = 5_000
// Backoff for consecutive check failures: 5/10/20/40min, capped at 60min — always
// shorter than the normal cadence so a transient failure recovers sooner. Note
// `computeBackoff` ignores `maxAttempts`; auto-check never gives up, so it is a
// placeholder only to satisfy RetryPolicy's strictObject shape.
const CHECK_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 1,
  backoff: 'exponential',
  baseDelayMs: 5 * 60 * 1000,
  maxDelayMs: 60 * 60 * 1000
}

@Injectable('AppUpdaterService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['WindowManager', 'SchedulerService', 'NotificationService'])
export class AppUpdaterService extends BaseService {
  private readonly pendingReleaseNotifications = new Set<string>()
  private cancellationToken: CancellationToken = new CancellationToken()
  private updateCheckResult: UpdateCheckResult | null = null
  // Consecutive scheduled-check failures, drives backoff; reset on success.
  private updateCheckFailures = 0
  // Era: the version the user chose to download. Scheduled checks wait so they cannot replace it.
  private chosenVersion: string | null = null
  private pendingCheck: Promise<UpdateCheckResult | null> | null = null
  private installerDownload: Promise<unknown> | null = null
  private portableDownload: { version: string; controller: AbortController; promise: Promise<string> } | null = null
  private portableFile: string | null = null
  private usesEraFeed = false

  protected async onInit(): Promise<void> {
    autoUpdater.logger = logger as Logger
    // Packaged builds use app-update.yml generated from electron-builder.yml;
    // development uses the repository's dev-app-update.yml.
    autoUpdater.forceDevUpdateConfig = !app.isPackaged
    // A portable build writes next to the user's executable, so it downloads only when asked.
    autoUpdater.autoDownload =
      !(isEraBuild() && this.isPortable()) && application.get('PreferenceService').get('app.dist.auto_update.enabled')
    // Never auto-install on quit - user must explicitly click "Install Now"
    // Auto-install on quit can cause issues: unexpected updates on restart,
    // corruption if system shuts down during install, or app uninstall on force shutdown
    autoUpdater.autoInstallOnAppQuit = false

    this.registerAutoUpdaterListeners()

    if (isWin) {
      ;(autoUpdater as NsisUpdater).installDirectory = application.getPath('app.install')
    }

    // Cancel an in-flight download when the test plan or channel changes — the
    // download targets the previously selected channel. The v2 settings UI
    // writes these preferences directly (no IPC), so react to the change here
    // rather than in a now-removed `App_SetTestPlan`/`App_SetTestChannel` handler.
    this.registerDisposable(
      application
        .get('PreferenceService')
        .subscribeMultipleChanges(['app.dist.test_plan.enabled', 'app.dist.test_plan.channel'], () =>
          this.cancelDownload()
        )
    )

    // Stop the scheduled check when this service stops (it depends on
    // SchedulerService, so SchedulerService is still alive at this point).
    this.registerDisposable(() => application.get('SchedulerService').unregister(AUTO_UPDATE_SCHEDULE_ID))
  }

  protected async onAllReady(): Promise<void> {
    application.get('PowerService').registerShutdownHandler(() => {
      autoUpdater.autoDownload = false
    })

    // Development builds skip automatic checks but still support manual checks.
    // Only Era's portable build performs update checks.
    if (!app.isPackaged || (this.isPortable() && !isEraBuild())) {
      return
    }
    this.scheduleNextUpdateCheck(INITIAL_CHECK_DELAY_MS)
  }

  protected async onStop(): Promise<void> {
    // Lets the partial file be removed before the process exits.
    this.portableDownload?.controller.abort()
    await this.portableDownload?.promise.catch(() => undefined)
  }

  private async publishReleaseNotification(releaseInfo: UpdateInfo): Promise<void> {
    if (this.pendingReleaseNotifications.has(releaseInfo.version)) return
    this.pendingReleaseNotifications.add(releaseInfo.version)
    try {
      const db = application.get('DbService').getDb()
      const key = `appUpdater:notification:${releaseInfo.version}`
      if (db.select().from(appStateTable).where(eq(appStateTable.key, key)).get()) return

      const releaseNotes =
        typeof releaseInfo.releaseNotes === 'string'
          ? releaseInfo.releaseNotes
          : (releaseInfo.releaseNotes
              ?.map(({ note }) => note)
              .filter(Boolean)
              .join('\n\n') ?? '')
      const title = t('notification.center.version_available', { version: releaseInfo.version })
      const summary = summarizeReleaseNotes(releaseNotes)
      const recorded = await application.get('NotificationService').publish(
        {
          eventKey: `release:${releaseInfo.version}`,
          category: 'official',
          kind: 'release',
          title,
          message: summary || title,
          createdAt: Date.now(),
          target: { kind: 'release', version: releaseInfo.version, releaseNotes }
        },
        { source: 'update' }
      )
      if (recorded) db.insert(appStateTable).values({ key, value: true }).onConflictDoNothing().run()
    } catch (error) {
      logger.warn('Failed to publish release notification', error as Error)
    } finally {
      this.pendingReleaseNotifications.delete(releaseInfo.version)
    }
  }

  private registerAutoUpdaterListeners(): void {
    const onError = (error: Error) => {
      logFailure(logger, 'update error', error, 'update.run', classifyUpdateFailure(error))
      application.get('IpcApiService').broadcastToType(WindowType.Main, 'app.updater.error', error)
    }
    autoUpdater.on('error', onError)
    this.registerDisposable(() => autoUpdater.removeListener('error', onError))

    const onUpdateAvailable = (releaseInfo: UpdateInfo) => {
      logger.info('update available', releaseInfo)
      const processedReleaseInfo = this.processReleaseInfo(releaseInfo)
      // A version the user picked is not news to them.
      if (!this.chosenVersion) void this.publishReleaseNotification(processedReleaseInfo)
      application
        .get('IpcApiService')
        .broadcastToType(
          WindowType.Main,
          'app.updater.available',
          isEraBuild() && this.isPortable()
            ? { ...processedReleaseInfo, downloadsAutomatically: false }
            : processedReleaseInfo
        )
    }
    autoUpdater.on('update-available', onUpdateAvailable)
    this.registerDisposable(() => autoUpdater.removeListener('update-available', onUpdateAvailable))

    const onUpdateNotAvailable = (updateInfo: UpdateInfo) => {
      const result = this.resolveNotAvailableResult(updateInfo)
      if (!result.isCurrent) {
        logger.warn(
          `managed feed target ${result.feedVersion} differs from installed ${result.currentVersion} (channel: ${autoUpdater.channel}) — treating as withheld, not current`
        )
      }
      const payload: AppUpdaterNotAvailablePayload = { isCurrent: result.isCurrent }
      application.get('IpcApiService').broadcastToType(WindowType.Main, 'app.updater.not_available', payload)
    }
    autoUpdater.on('update-not-available', onUpdateNotAvailable)
    this.registerDisposable(() => autoUpdater.removeListener('update-not-available', onUpdateNotAvailable))

    const onDownloadProgress = (progress: ProgressInfo) => {
      application.get('IpcApiService').broadcastToType(WindowType.Main, 'app.updater.download_progress', progress)
    }
    autoUpdater.on('download-progress', onDownloadProgress)
    this.registerDisposable(() => autoUpdater.removeListener('download-progress', onDownloadProgress))

    const onUpdateDownloaded = (releaseInfo: UpdateInfo) => {
      const processedReleaseInfo = this.processReleaseInfo(releaseInfo)
      application.get('IpcApiService').broadcastToType(WindowType.Main, 'app.updater.downloaded', processedReleaseInfo)
      logger.info('update downloaded', processedReleaseInfo)
    }
    autoUpdater.on('update-downloaded', onUpdateDownloaded)
    this.registerDisposable(() => autoUpdater.removeListener('update-downloaded', onUpdateDownloaded))
  }

  private async getUpdateRequest() {
    const currentVersion = app.getVersion()
    const bridge = isMacElectronBridgePackage()
    const testPlan = !bridge && application.get('PreferenceService').get('app.dist.test_plan.enabled')
    const requestedChannel = testPlan
      ? application.get('PreferenceService').get('app.dist.test_plan.channel') || UpgradeChannel.RC
      : UpgradeChannel.LATEST

    // Era has no regional feed, so it does not look the egress country up.
    const ipCountry = isEraBuild() ? '' : await regionService.getCountry()
    const region: ReleaseRegion = ipCountry.toLowerCase() === 'cn' ? 'cn' : 'global'
    const edition = getAppEdition()
    const updateChannel = getEditionUpdateChannel(requestedChannel, edition)

    const updateHeaders = {
      ...getUpdateHeaders({ region, edition }),
      ...(bridge && { 'X-Desktop-Update-Bridge': 'cn-macos' })
    }

    return { currentVersion, edition, ipCountry, region, testPlan, updateChannel, updateHeaders }
  }

  private async configureUpdaterForCheck() {
    const { currentVersion, edition, ipCountry, region, testPlan, updateChannel, updateHeaders } =
      await this.getUpdateRequest()

    autoUpdater.requestHeaders = {
      ...autoUpdater.requestHeaders,
      ...updateHeaders
    }

    logger.info(
      `Using managed update feed for version ${currentVersion}, edition: ${edition}, testPlan: ${testPlan}, channel: ${updateChannel}, region: ${region} (IP country: ${ipCountry})`
    )
    autoUpdater.channel = updateChannel

    // Era reads its feed from GitHub releases, where electron-updater decides what is
    // offerable with `allowPrerelease` instead of Cherry's channel suffixes. The RC/BETA
    // channels mean "include pre-releases"; LATEST keeps rc builds out of a stable install.
    if (isEraBuild()) {
      autoUpdater.allowPrerelease = allowPrereleaseForChannel(updateChannel)
      // The built-in provider serves the stable channel; it is set again only after being replaced.
      if (autoUpdater.allowPrerelease) this.setEraFeed(eraReleaseFeed())
      else if (this.usesEraFeed) this.setEraFeed(null)
      logger.info('Era update channel resolved', {
        channel: updateChannel,
        allowPrerelease: autoUpdater.allowPrerelease
      })
    }

    // disable downgrade after change the channel
    autoUpdater.allowDowngrade = false
    // The updater falls back to a full download when blockmaps or the cached base are unavailable.
    autoUpdater.disableDifferentialDownload = false
  }

  private setEraFeed(feed: ReturnType<typeof eraReleaseFeed> | null): void {
    autoUpdater.setFeedURL(feed ?? ERA_UPDATE_FEED)
    this.usesEraFeed = feed !== null
  }

  private async fetchEraReleaseHistory(): Promise<ReleaseNotesEntry[] | null> {
    try {
      const current = app.getVersion()
      return (await listEraReleases())
        .filter(({ notes, prerelease, version }) => notes && (!prerelease || version === current))
        .map(({ version, notes }) => ({ version, releaseNotes: notes }))
    } catch (error) {
      logger.warn('Failed to fetch Era release history', error as Error)
      return null
    }
  }

  private async fetchReleaseHistory(): Promise<ReleaseNotesEntry[] | null> {
    try {
      const { updateHeaders } = await this.getUpdateRequest()
      const response = await net.fetch(RELEASE_HISTORY_URL, {
        headers: updateHeaders,
        redirect: 'follow',
        signal: AbortSignal.timeout(RELEASE_HISTORY_TIMEOUT_MS)
      })

      if (!response.ok) {
        throw new Error(`Release history request failed with HTTP ${response.status}`)
      }

      const contentLength = Number(response.headers.get('content-length'))
      if (Number.isFinite(contentLength) && contentLength > RELEASE_HISTORY_MAX_BYTES) {
        throw new Error('Release history response exceeds the size limit')
      }

      const source = await response.text()
      if (Buffer.byteLength(source, 'utf8') > RELEASE_HISTORY_MAX_BYTES) {
        throw new Error('Release history response exceeds the size limit')
      }

      return parseReleaseHistory(source)
    } catch (error) {
      logger.warn('Failed to fetch release history', error as Error)
      return null
    }
  }

  public async queryUpdateAvailability(): Promise<
    | { status: 'unsupported' }
    | { status: 'current'; currentVersion: string }
    | { status: 'available'; currentVersion: string; version: string }
  > {
    if (this.isPortable() && !isEraBuild()) return { status: 'unsupported' }
    const { currentVersion, updateChannel, updateHeaders } = await this.getUpdateRequest()
    const updater = new ReleaseNotesUpdater()
    updater.logger = logger as Logger
    updater.forceDevUpdateConfig = !app.isPackaged
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.requestHeaders = updateHeaders
    updater.channel = updateChannel
    updater.allowDowngrade = false
    if (isEraBuild()) {
      updater.allowPrerelease = allowPrereleaseForChannel(updateChannel)
      if (updater.allowPrerelease) updater.setFeedURL(eraReleaseFeed())
    }
    const result = await updater.checkForUpdates()
    if (!result) throw new Error('Update query did not produce a result')
    return result.isUpdateAvailable
      ? { status: 'available', currentVersion, version: result.updateInfo.version }
      : { status: 'current', currentVersion }
  }

  public async getLatestReleaseNotes(): Promise<ReleaseNotesEntry | null> {
    try {
      const { updateChannel, updateHeaders } = await this.getUpdateRequest()
      const updater = new ReleaseNotesUpdater()
      updater.logger = logger as Logger
      updater.forceDevUpdateConfig = !app.isPackaged
      updater.autoDownload = false
      updater.autoInstallOnAppQuit = false
      updater.requestHeaders = updateHeaders
      updater.channel = updateChannel
      updater.allowDowngrade = false

      const result = await updater.checkForUpdates()
      if (!result?.isUpdateAvailable) {
        return null
      }

      const releaseNotes = result.updateInfo.releaseNotes
      if (typeof releaseNotes !== 'string' || !releaseNotes.trim()) {
        return null
      }

      return { releaseNotes, version: result.updateInfo.version }
    } catch (error) {
      logger.warn('Failed to fetch latest release notes', error as Error)
      return null
    }
  }

  /** Era: the releases the update dialog and the version picker offer to this build. */
  public async listReleaseChoices(): Promise<OutputFor<'app.updater.releases.list'>> {
    this.assertEraBuild()
    const portable = this.isPortable()
    const releases = await listEraReleases()
    return {
      currentVersion: app.getVersion(),
      portableDirectory: portable ? application.getPath('app.portable_dir') : null,
      ownDataFolder: [getActiveBrand().ownDataDirs?.home, getActiveBrand().ownDataDirs?.portableHome].includes(
        path.basename(application.getPath('cherry.home'))
      ),
      releases: releases.flatMap((release) => {
        const linuxAsset = process.env.APPIMAGE ? release.appImage : release.deb
        const asset = portable ? release.portable : isLinux ? linuxAsset : release.installer
        // A release without a Linux package would only lead a Linux user to Windows files.
        if (isLinux && !asset) return []
        const updateInfoFile = isLinux ? 'latest-linux.yml' : 'latest.yml'
        return {
          version: release.version,
          publishedAt: release.publishedAt,
          prerelease: release.prerelease,
          notes: release.notes,
          pageUrl: release.pageUrl,
          fileName: asset?.name ?? '',
          sizeBytes: asset?.size ?? 0,
          installable: portable
            ? Boolean(asset?.sha256)
            : Boolean(asset) && release.updateInfoFiles.includes(updateInfoFile) && (isWin || isLinux)
        }
      })
    }
  }

  /**
   * Era: download one release, newer or older, and verify it. `quitAndInstall` applies it later.
   * Installed builds go through electron-updater (streamed, SHA-512); portable builds save the
   * published executable next to the running one (streamed, SHA-256).
   */
  public async downloadEraRelease(version: string): Promise<OutputFor<'app.updater.release.download'>> {
    this.assertEraBuild()
    try {
      if (this.isPortable()) await this.downloadPortableRelease(version)
      else await this.downloadInstallerRelease(version)
    } catch (error) {
      throw toDownloadError(error)
    }
    return { tasksRunning: application.get('RuntimeActivityService').hasActiveTasks() }
  }

  private assertEraBuild(): void {
    if (!isEraBuild()) {
      throw new IpcError(IpcErrorCode.INTERNAL, 'Release downloads are only available for the Era build')
    }
  }

  private async downloadInstallerRelease(version: string): Promise<void> {
    await this.pendingCheck?.catch(() => undefined)
    const offered = this.updateCheckResult?.isUpdateAvailable && this.updateCheckResult.updateInfo.version === version
    if (!offered) await this.checkExactRelease(version)
    // Joins a download of this version that is already running.
    this.installerDownload = autoUpdater.downloadUpdate(this.cancellationToken)
    await this.installerDownload
  }

  /** Points the updater at one release, replacing whatever it was downloading. */
  private async checkExactRelease(version: string): Promise<void> {
    const replaced = this.installerDownload ?? this.updateCheckResult?.downloadPromise
    this.cancelDownload()
    await replaced?.catch(() => undefined)

    const { updateHeaders } = await this.getUpdateRequest()
    const autoDownload = autoUpdater.autoDownload
    this.chosenVersion = version
    autoUpdater.requestHeaders = { ...autoUpdater.requestHeaders, ...updateHeaders }
    autoUpdater.autoDownload = false
    autoUpdater.allowDowngrade = true
    this.setEraFeed(eraReleaseFeed(version))
    try {
      this.updateCheckResult = await autoUpdater.checkForUpdates()
    } finally {
      autoUpdater.autoDownload = autoDownload
      autoUpdater.allowDowngrade = false
    }
    if (!this.updateCheckResult?.isUpdateAvailable) throw new IpcError(appUpdateErrorCodes.UNAVAILABLE)
  }

  private async downloadPortableRelease(version: string): Promise<void> {
    if (this.portableDownload?.version === version) {
      await this.portableDownload.promise
      return
    }
    this.cancelDownload()
    this.chosenVersion = version
    const controller = new AbortController()
    const promise = this.fetchPortableRelease(version, controller.signal)
    this.portableDownload = { version, controller, promise }
    try {
      this.portableFile = await promise
    } catch (error) {
      if (!controller.signal.aborted) {
        this.chosenVersion = null
        logger.warn('Portable update download failed', error as Error)
        application.get('IpcApiService').broadcastToType(WindowType.Main, 'app.updater.error', error as Error)
      }
      throw error
    } finally {
      if (this.portableDownload?.controller === controller) this.portableDownload = null
    }
  }

  private async fetchPortableRelease(version: string, signal: AbortSignal): Promise<string> {
    const release = (await listEraReleases()).find((candidate) => candidate.version === version)
    const asset = release?.portable
    if (!release || !asset) throw new IpcError(appUpdateErrorCodes.UNAVAILABLE)

    const info: UpdateInfo = {
      version,
      files: [{ url: asset.url, size: asset.size, sha512: '' }],
      path: asset.name,
      sha512: '',
      releaseDate: release.publishedAt,
      releaseNotes: release.notes
    }
    const ipc = application.get('IpcApiService')
    ipc.broadcastToType(WindowType.Main, 'app.updater.available', info)

    let reportedPercent = -1
    const file = await downloadPortable(asset, {
      signal,
      onProgress: (transferred) => {
        const percent = Math.floor((transferred / asset.size) * 100)
        if (percent === reportedPercent) return
        reportedPercent = percent
        ipc.broadcastToType(WindowType.Main, 'app.updater.download_progress', {
          percent,
          transferred,
          total: asset.size,
          delta: 0,
          bytesPerSecond: 0
        })
      }
    })
    ipc.broadcastToType(WindowType.Main, 'app.updater.downloaded', info)
    logger.info('Era portable release downloaded', { version, file })
    return file
  }

  public async getReleaseHistory(): Promise<ReleaseNotesEntry[] | null> {
    if (isEraBuild()) {
      const history = await this.fetchEraReleaseHistory()
      return history?.length ? history : null
    }

    const [history, latestRelease] = await Promise.all([this.fetchReleaseHistory(), this.getLatestReleaseNotes()])

    if (!history) {
      return latestRelease ? [latestRelease] : null
    }

    return latestRelease ? mergeReleaseHistory([latestRelease], history) : history
  }

  public async getUpgradeReleaseNotes(targetVersion: string): Promise<OutputFor<'app.updater.upgrade_notes.get'>> {
    const fromVersion = app.getVersion()
    if (
      !isStableReleaseVersion(fromVersion) ||
      !isStableReleaseVersion(targetVersion) ||
      !semver.gt(targetVersion, fromVersion)
    ) {
      throw new IpcError(IpcErrorCode.VALIDATION_FAILED, 'Expected a stable upgrade range')
    }
    const history = isEraBuild() ? await this.fetchEraReleaseHistory() : await this.fetchReleaseHistory()
    return {
      fromVersion,
      toVersion: targetVersion,
      historyStatus: history ? 'available' : 'unavailable',
      releases: (history ?? [])
        .filter(({ version }) => semver.gt(version, fromVersion) && semver.lte(version, targetVersion))
        .sort((left, right) => semver.rcompare(left.version, right.version))
    }
  }

  public cancelDownload() {
    this.cancellationToken.cancel()
    this.cancellationToken = new CancellationToken()
    if (autoUpdater.autoDownload) {
      this.updateCheckResult?.cancellationToken?.cancel()
    }
    this.portableDownload?.controller.abort()
    this.chosenVersion = null
    this.portableFile = null
  }

  private isPortable(): boolean {
    return isWin && 'PORTABLE_EXECUTABLE_DIR' in process.env
  }

  /**
   * Throwing core of the update check: updater setup → check → (manual) download
   * trigger. A check/network failure REJECTS so callers that need a failure
   * signal — the scheduler's backoff — can observe it. The public IPC entry
   * `checkForUpdates()` wraps this and swallows the error to preserve its
   * event-driven contract: errors reach the renderer via the `UpdateError`
   * broadcast (see `registerAutoUpdaterListeners`), not the return value.
   */
  private async performUpdateCheck() {
    const era = isEraBuild()
    // Cherry's analytics has no business knowing when an Era install checks for updates.
    if (!era) void application.get('AnalyticsService').trackAppUpdate()

    if ((this.isPortable() && !era) || this.chosenVersion) {
      return {
        currentVersion: app.getVersion(),
        updateInfo: null
      }
    }

    this.pendingCheck = this.configureUpdaterForCheck().then(() => autoUpdater.checkForUpdates())
    this.updateCheckResult = await this.pendingCheck
    logger.info(
      `update check result: ${this.updateCheckResult?.isUpdateAvailable}, channel: ${autoUpdater.channel}, currentVersion: ${autoUpdater.currentVersion}`
    )

    if (this.updateCheckResult?.isUpdateAvailable && !autoUpdater.autoDownload && !this.isPortable()) {
      // 如果 autoDownload 为 false，则需要再调用下面的函数触发下
      // do not use await, because it will block the return of this function
      logger.info('downloadUpdate manual by check for updates', this.cancellationToken)
      this.installerDownload = autoUpdater.downloadUpdate(this.cancellationToken)
      // Failures reach the renderer through the 'error' event.
      void this.installerDownload?.catch(() => undefined)
    }

    return {
      currentVersion: autoUpdater.currentVersion,
      updateInfo: this.updateCheckResult?.isUpdateAvailable ? this.updateCheckResult?.updateInfo : null
    }
  }

  public async checkForUpdates() {
    // A check the user asks for drops an earlier choice of version, unless it is still downloading.
    if (!this.portableDownload) {
      this.chosenVersion = null
      this.portableFile = null
    }
    try {
      return await this.performUpdateCheck()
    } catch (error) {
      logFailure(logger, 'Failed to check for update:', error, 'update.check', classifyUpdateFailure(error))
      return {
        currentVersion: app.getVersion(),
        updateInfo: null
      }
    }
  }

  /**
   * Arm the next automatic check on SchedulerService as a one-shot `delayMs`
   * from now. Re-registering the same id replaces the prior timer, so the
   * callback re-arming itself with a freshly computed delay (jitter on success,
   * backoff on failure) forms the recurring loop. The returned Disposable is
   * discarded; cleanup is the single `unregister` registered in `onInit`.
   */
  private scheduleNextUpdateCheck(delayMs: number): void {
    application
      .get('SchedulerService')
      .registerSchedule(AUTO_UPDATE_SCHEDULE_ID, { kind: 'once', at: Date.now() + delayMs }, () =>
        this.runScheduledUpdateCheck()
      )
  }

  private async runScheduledUpdateCheck(): Promise<void> {
    try {
      // Gate per tick rather than subscribing to the preference: when disabled
      // the loop keeps ticking (harmless no-op) and resumes automatically once
      // re-enabled. Only the detection failure of `performUpdateCheck` drives
      // backoff — the manual download trigger is fire-and-forget and surfaces
      // its own errors via the `UpdateError` event.
      if (application.get('PreferenceService').get('app.dist.auto_update.enabled')) {
        await this.performUpdateCheck()
      }
      this.updateCheckFailures = 0
      this.scheduleNextUpdateCheck(this.nextUpdateCheckDelayMs())
    } catch {
      this.updateCheckFailures++
      const backoffMs = computeBackoff(CHECK_RETRY_POLICY, this.updateCheckFailures)
      logger.warn(`scheduled update check failed, backing off for ${backoffMs}ms`)
      this.scheduleNextUpdateCheck(backoffMs)
    }
  }

  private nextUpdateCheckDelayMs(): number {
    return Math.round(CHECK_INTERVAL_MS * (1 + (Math.random() * 2 - 1) * CHECK_JITTER_RATIO))
  }

  public quitAndInstall() {
    // Releases without folders of their own register autostart under another name, so ours would stay behind.
    if (isEraBuild() && this.chosenVersion && semver.lt(this.chosenVersion, ERA_OWN_FOLDERS_SINCE)) {
      application.get('AppService').removeOwnLoginItem()
    }
    if (isEraBuild() && this.isPortable()) {
      const file = this.portableFile
      if (!file || !existsSync(file)) {
        throw new IpcError(appUpdateErrorCodes.UNAVAILABLE, 'The downloaded portable file is missing')
      }
      setImmediate(() => application.quitAndStart(file))
      return
    }
    application.markQuitting()
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
  }

  /**
   * Feed/install mismatch means withheld (withdrawn/stale/staged). A prerelease install stays
   * current against an older (e.g. stable) feed, but not when the feed advertises a newer version.
   * Unparseable versions stay current.
   */
  private resolveNotAvailableResult(updateInfo: UpdateInfo | null | undefined): {
    currentVersion: string
    feedVersion: string | null
    isCurrent: boolean
  } {
    const currentVersion = app.getVersion()
    const feedVersion = updateInfo?.version || null
    let isCurrent = true
    if (feedVersion) {
      try {
        isCurrent =
          semver.eq(feedVersion, currentVersion) ||
          (semver.prerelease(currentVersion) !== null && !semver.gt(feedVersion, currentVersion))
      } catch {
        // Unparseable versions fail closed to current.
      }
    }
    return { currentVersion, feedVersion, isCurrent }
  }

  /**
   * Process release info to handle multi-language release notes
   * @param releaseInfo - Original release info from updater
   * @returns Processed release info with localized release notes
   */
  private processReleaseInfo(releaseInfo: UpdateInfo): UpdateInfo {
    const processedInfo = { ...releaseInfo }

    // Handle multi-language release notes in string format
    if (releaseInfo.releaseNotes && typeof releaseInfo.releaseNotes === 'string') {
      if (hasMultiLanguageReleaseNotes(releaseInfo.releaseNotes)) {
        try {
          const language = getAppLanguage()
          processedInfo.releaseNotes = localizeReleaseNotes(releaseInfo.releaseNotes, language)
        } catch (error) {
          logger.error('Failed to localize release notes', error as Error)
        }
      }
    }

    return processedInfo
  }
}
