/**
 * AppUpdaterService in the Era build: what it asks and sends, how each build kind downloads a
 * version, and that the portable build only acts on request. electron-updater's `autoUpdater` is
 * faked here; the provider itself runs for real in `eraUpdate/__tests__`.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { mockNotificationService } from '@test-mocks/main/application'
import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import { app, net } from 'electron'
import { autoUpdater } from 'electron-updater'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { regionService } from '@main/services/RegionService'
import { UpgradeChannel } from '@shared/data/preference/preferenceTypes'
import { appUpdateErrorCodes } from '@shared/ipc/errors/appUpdate'

import { AppUpdaterService } from '../AppUpdaterService'
import { apiReleases, type FakeRelease, fakePortable } from '../eraUpdate/__tests__/fakeReleaseFeed'

const state = vi.hoisted(() => ({
  isWin: true,
  isLinux: false,
  activeTasks: false,
  removeOwnLoginItem: vi.fn(),
  trackAppUpdate: vi.fn(),
  broadcastToType: vi.fn()
}))

vi.mock('@main/core/lifecycle', () => ({
  BaseService: class {
    registerDisposable() {}
  },
  Injectable: () => (target: unknown) => target,
  ServicePhase: () => (target: unknown) => target,
  DependsOn: () => (target: unknown) => target,
  Phase: { WhenReady: 'whenReady' }
}))

vi.mock('@main/core/platform', () => ({
  get isWin() {
    return state.isWin
  },
  get isLinux() {
    return state.isLinux
  }
}))

vi.mock('@main/utils/appEdition', () => ({ getAppEdition: () => 'global' }))
vi.mock('@main/core/macElectronBridge', () => ({ isMacElectronBridgePackage: () => false }))
vi.mock('@main/services/RegionService', () => ({ regionService: { getCountry: vi.fn(async () => 'US') } }))
vi.mock('@main/utils/systemInfo', () => ({
  generateUserAgent: () => 'test-user-agent',
  getClientId: () => 'test-client-id'
}))

vi.mock('electron-updater', () => ({
  autoUpdater: {
    on: vi.fn(),
    removeListener: vi.fn(),
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn()
  },
  AppUpdater: class {},
  Provider: class {}
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  const result = mockApplicationFactory()
  const get = result.application.get.getMockImplementation()!
  result.application.get.mockImplementation((name: string) => {
    if (name === 'AnalyticsService') return { trackAppUpdate: state.trackAppUpdate }
    if (name === 'IpcApiService') return { broadcastToType: state.broadcastToType }
    if (name === 'RuntimeActivityService') return { hasActiveTasks: () => state.activeTasks }
    if (name === 'AppService') return { removeOwnLoginItem: state.removeOwnLoginItem }
    return get(name)
  })
  return result
})

const RELEASES: FakeRelease[] = [
  { version: '9.3.0-rc.1', prerelease: true },
  { version: '9.2.0', notes: '- Invented newer change', portable: fakePortable('9.2.0') },
  { version: '9.1.0', notes: '- Invented older change' }
]

const events = (name: string) =>
  state.broadcastToType.mock.calls.filter(([, event]) => event === name).map(([, , payload]) => payload)

const updaterListener = (name: string) =>
  vi.mocked(autoUpdater.on).mock.calls.find(([event]) => event === name)![1] as (info: unknown) => void

describe('AppUpdaterService in the Era build', () => {
  let folder: string
  let releases: FakeRelease[]
  let requested: string[]
  let corrupt: boolean

  beforeEach(() => {
    vi.clearAllMocks()
    MockMainPreferenceServiceUtils.resetMocks()
    MockMainPreferenceServiceUtils.setPreferenceValue('app.dist.test_plan.enabled', false)
    MockMainPreferenceServiceUtils.setPreferenceValue('app.dist.test_plan.channel', UpgradeChannel.LATEST)
    MockMainPreferenceServiceUtils.setPreferenceValue('app.dist.auto_update.enabled', true)
    vi.stubGlobal('__APP_BRAND__', 'era')
    state.isWin = true
    state.isLinux = false
    state.activeTasks = false
    releases = RELEASES
    requested = []
    corrupt = false
    folder = mkdtempSync(path.join(tmpdir(), 'era-updater-'))
    vi.mocked(app.getVersion).mockReturnValue('9.1.0')
    vi.mocked(application.getPath).mockImplementation((key: string, filename?: string) =>
      key === 'app.portable_executable'
        ? path.join(folder, 'Era-Agent-9.1.0-win-x64-portable.exe')
        : path.join(folder, filename ?? '')
    )
    vi.mocked(net.fetch).mockImplementation(async (input) => {
      const url = String(input)
      requested.push(url)
      if (url.startsWith('https://api.github.com/')) return new Response(JSON.stringify(apiReleases(releases)))
      const version = /era-v([^/]+)\//.exec(url)![1]
      const body = corrupt ? Buffer.alloc(fakePortable(version).length, 'x') : fakePortable(version)
      return new Response(new Uint8Array(body), { headers: { 'content-length': String(body.length) } })
    })
    Object.assign(autoUpdater, {
      requestHeaders: {},
      channel: '',
      allowDowngrade: false,
      allowPrerelease: false,
      autoDownload: true,
      currentVersion: '9.1.0'
    })
    vi.mocked(autoUpdater.checkForUpdates).mockResolvedValue(null)
    vi.mocked(autoUpdater.downloadUpdate).mockResolvedValue([])
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(folder, { recursive: true, force: true })
  })

  const installed = () => new AppUpdaterService()

  const portable = () => {
    vi.stubEnv('PORTABLE_EXECUTABLE_DIR', folder)
    const service = new AppUpdaterService()
    ;(service as unknown as { onInit: () => void }).onInit()
    return service
  }

  describe('requests', () => {
    it('sends GitHub no client, region or install identifiers, and tells analytics nothing', async () => {
      await installed().checkForUpdates()

      expect(autoUpdater.requestHeaders).toEqual({
        'User-Agent': 'test-user-agent',
        'Cache-Control': 'no-cache',
        'x-user-staging-id': '00000000-0000-0000-0000-000000000000'
      })
      expect(regionService.getCountry).not.toHaveBeenCalled()
      expect(state.trackAppUpdate).not.toHaveBeenCalled()
    })

    it('leaves the built-in provider in place for the stable channel and replaces it for pre-releases', async () => {
      const service = installed()

      await service.checkForUpdates()
      expect(autoUpdater.setFeedURL).not.toHaveBeenCalled()
      expect(autoUpdater.allowPrerelease).toBe(false)

      MockMainPreferenceServiceUtils.setPreferenceValue('app.dist.test_plan.enabled', true)
      MockMainPreferenceServiceUtils.setPreferenceValue('app.dist.test_plan.channel', UpgradeChannel.RC)
      await service.checkForUpdates()
      expect(autoUpdater.setFeedURL).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'custom' }))
      expect(autoUpdater.allowPrerelease).toBe(true)

      MockMainPreferenceServiceUtils.setPreferenceValue('app.dist.test_plan.enabled', false)
      await service.checkForUpdates()
      expect(autoUpdater.setFeedURL).toHaveBeenLastCalledWith({
        provider: 'github',
        owner: 'usunrise88',
        repo: 'era-agent'
      })
    })

    it('takes release history and upgrade notes from the Era releases, never from Cherry', async () => {
      const service = installed()

      await expect(service.getReleaseHistory()).resolves.toEqual([
        { version: '9.2.0', releaseNotes: '- Invented newer change' },
        { version: '9.1.0', releaseNotes: '- Invented older change' }
      ])
      await expect(service.getUpgradeReleaseNotes('9.2.0')).resolves.toMatchObject({
        historyStatus: 'available',
        releases: [{ version: '9.2.0', releaseNotes: '- Invented newer change' }]
      })
      expect(requested.every((url) => url.startsWith('https://api.github.com/repos/usunrise88/era-agent/'))).toBe(true)
    })

    it('reports history as unavailable when GitHub refuses', async () => {
      vi.mocked(net.fetch).mockResolvedValue(new Response('rate limited', { status: 403 }))

      await expect(installed().getReleaseHistory()).resolves.toBeNull()
    })
  })

  describe('release choices', () => {
    it('describes the portable file for a portable build and the installer otherwise', async () => {
      const forPortable = await portable().listReleaseChoices()
      expect(forPortable.portableDirectory).toBe(folder)
      expect(forPortable.releases[1]).toMatchObject({
        version: '9.2.0',
        fileName: 'Era-Agent-9.2.0-win-x64-portable.exe',
        sizeBytes: fakePortable('9.2.0').length,
        installable: true
      })

      vi.unstubAllEnvs()
      const forInstaller = await installed().listReleaseChoices()
      expect(forInstaller.portableDirectory).toBeNull()
      expect(forInstaller.releases[1]).toMatchObject({ fileName: 'Era-Agent-9.2.0-win-x64-setup.exe' })
    })

    it('marks releases it cannot install by itself', async () => {
      releases = [
        { version: '9.2.0', digest: false },
        { version: '9.0.0', updateInfo: false }
      ]

      const forPortable = await portable().listReleaseChoices()
      vi.unstubAllEnvs()
      const forInstaller = await installed().listReleaseChoices()

      // A portable file without a checksum cannot be verified; an installer needs `latest.yml`.
      expect(forPortable.releases.map(({ installable }) => installable)).toEqual([false, true])
      expect(forInstaller.releases.map(({ installable }) => installable)).toEqual([true, false])
    })

    it('offers a Linux build only releases with its kind of package', async () => {
      state.isWin = false
      state.isLinux = true
      releases = [{ version: '9.2.0', linux: true }, { version: '9.0.0' }]

      vi.stubEnv('APPIMAGE', '/opt/invented/Era-Agent.AppImage')
      const appImage = await installed().listReleaseChoices()
      vi.stubEnv('APPIMAGE', '')
      const deb = await installed().listReleaseChoices()

      expect(appImage.releases).toEqual([
        expect.objectContaining({ fileName: 'Era-Agent-9.2.0-linux-x64.AppImage', installable: true })
      ])
      expect(deb.releases).toEqual([
        expect.objectContaining({ fileName: 'Era-Agent-9.2.0-linux-x64.deb', installable: true })
      ])
    })
  })

  describe('portable build', () => {
    it('only announces an update: nothing is downloaded until asked', async () => {
      const service = portable()
      expect(autoUpdater.autoDownload).toBe(false)
      vi.mocked(autoUpdater.checkForUpdates).mockResolvedValue({
        isUpdateAvailable: true,
        updateInfo: { version: '9.2.0' }
      } as never)

      await service.checkForUpdates()
      updaterListener('update-available')({ version: '9.2.0', releaseNotes: '- Invented newer change' })

      expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled()
      expect(events('app.updater.available')).toEqual([
        { version: '9.2.0', releaseNotes: '- Invented newer change', downloadsAutomatically: false }
      ])
    })

    it('downloads next to the running file, verifies it and restarts from it', async () => {
      const service = portable()

      await expect(service.downloadEraRelease('9.2.0')).resolves.toEqual({ tasksRunning: false })

      const file = path.join(folder, 'Era-Agent-9.2.0-win-x64-portable.exe')
      expect(readFileSync(file)).toEqual(fakePortable('9.2.0'))
      expect(events('app.updater.available')[0]).toMatchObject({
        version: '9.2.0',
        files: [{ size: fakePortable('9.2.0').length }]
      })
      expect(events('app.updater.download_progress').at(-1)).toMatchObject({
        percent: 100,
        transferred: fakePortable('9.2.0').length
      })
      expect(events('app.updater.downloaded')).toHaveLength(1)

      service.quitAndInstall()
      await vi.waitFor(() => expect(application.quitAndStart).toHaveBeenCalledWith(file))
      expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled()
    })

    // A release from before Era had names of its own cannot see this autostart entry, so it would be
    // left starting the newer file at every sign-in.
    it.each([
      { version: '0.4.1', removed: true },
      { version: '9.2.0', removed: false }
    ])('restarting into $version removes its own autostart entry: $removed', async ({ version, removed }) => {
      releases = [{ version, portable: fakePortable(version) }]
      const service = portable()
      await service.downloadEraRelease(version)

      service.quitAndInstall()

      expect(state.removeOwnLoginItem.mock.calls.length > 0).toBe(removed)
    })

    it('says when agent tasks would be interrupted by a restart', async () => {
      state.activeTasks = true

      await expect(portable().downloadEraRelease('9.2.0')).resolves.toEqual({ tasksRunning: true })
    })

    it('keeps a downloaded version until the user asks for a new check', async () => {
      const service = portable()
      await service.downloadEraRelease('9.2.0')

      await (service as any).performUpdateCheck()
      expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled()

      await service.checkForUpdates()
      expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce()
      expect(() => service.quitAndInstall()).toThrow()
    })

    it('refuses to restart when no verified file is there', () => {
      const service = portable()

      expect(() => service.quitAndInstall()).toThrow('missing')
      expect(application.quitAndStart).not.toHaveBeenCalled()
      expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled()
    })

    it('reports a damaged download and keeps no file', async () => {
      corrupt = true
      const service = portable()

      await expect(service.downloadEraRelease('9.2.0')).rejects.toMatchObject({
        code: appUpdateErrorCodes.CHECKSUM_MISMATCH
      })

      expect(existsSync(path.join(folder, 'Era-Agent-9.2.0-win-x64-portable.exe'))).toBe(false)
      expect(events('app.updater.error')).toHaveLength(1)
      expect(events('app.updater.downloaded')).toHaveLength(0)
    })

    it('cancels without reporting an error', async () => {
      const service = portable()
      vi.mocked(net.fetch).mockImplementation(async (input, init) => {
        if (String(input).startsWith('https://api.github.com/')) {
          return new Response(JSON.stringify(apiReleases(releases)))
        }
        const signal = (init as RequestInit).signal!
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array([1]))
              signal.addEventListener('abort', () => controller.error(signal.reason))
              service.cancelDownload()
            }
          })
        )
      })

      await expect(service.downloadEraRelease('9.2.0')).rejects.toMatchObject({ code: appUpdateErrorCodes.CANCELLED })
      expect(events('app.updater.error')).toHaveLength(0)
    })

    it('can go back to an older version the same way', async () => {
      vi.mocked(app.getVersion).mockReturnValue('9.2.0')
      vi.mocked(application.getPath).mockImplementation((key: string, filename?: string) =>
        key === 'app.portable_executable'
          ? path.join(folder, 'Era-Agent-9.2.0-win-x64-portable.exe')
          : path.join(folder, filename ?? '')
      )

      await portable().downloadEraRelease('9.1.0')

      expect(readFileSync(path.join(folder, 'Era-Agent-9.1.0-win-x64-portable.exe'))).toEqual(fakePortable('9.1.0'))
    })

    it('reports a version with no portable file as unavailable', async () => {
      await expect(portable().downloadEraRelease('8.0.0')).rejects.toMatchObject({
        code: appUpdateErrorCodes.UNAVAILABLE
      })
    })
  })

  describe('installed build', () => {
    it('points the updater at one chosen older release, downgrading only for that check', async () => {
      vi.mocked(app.getVersion).mockReturnValue('9.2.0')
      const during: unknown[] = []
      vi.mocked(autoUpdater.checkForUpdates).mockImplementation(async () => {
        during.push({ downgrade: autoUpdater.allowDowngrade, autoDownload: autoUpdater.autoDownload })
        return { isUpdateAvailable: true, updateInfo: { version: '9.1.0' } } as never
      })

      await installed().downloadEraRelease('9.1.0')

      expect(autoUpdater.setFeedURL).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'custom', version: '9.1.0' })
      )
      expect(during).toEqual([{ downgrade: true, autoDownload: false }])
      expect(autoUpdater.allowDowngrade).toBe(false)
      expect(autoUpdater.autoDownload).toBe(true)
      expect(autoUpdater.downloadUpdate).toHaveBeenCalledOnce()
    })

    it('does not announce a picked version as news, and does not let a scheduled check replace it', async () => {
      const service = installed()
      ;(service as unknown as { onInit: () => void }).onInit()
      vi.mocked(autoUpdater.checkForUpdates).mockImplementation(async () => {
        updaterListener('update-available')({ version: '9.0.0' })
        return { isUpdateAvailable: true, updateInfo: { version: '9.0.0' } } as never
      })

      await service.downloadEraRelease('9.0.0')
      await (service as any).performUpdateCheck()

      expect(mockNotificationService.publish).not.toHaveBeenCalled()
      expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce()
    })

    it('downloads the offered update without moving the updater elsewhere', async () => {
      vi.mocked(autoUpdater.checkForUpdates).mockResolvedValue({
        isUpdateAvailable: true,
        updateInfo: { version: '9.2.0' }
      } as never)
      const service = installed()
      await service.checkForUpdates()

      await service.downloadEraRelease('9.2.0')

      expect(autoUpdater.setFeedURL).not.toHaveBeenCalled()
      expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce()
      expect(autoUpdater.downloadUpdate).toHaveBeenCalled()
    })

    it('reports a damaged installer', async () => {
      vi.mocked(autoUpdater.checkForUpdates).mockResolvedValue({
        isUpdateAvailable: true,
        updateInfo: { version: '9.2.0' }
      } as never)
      vi.mocked(autoUpdater.downloadUpdate).mockRejectedValue(
        Object.assign(new Error('sha512 checksum mismatch'), { code: 'ERR_CHECKSUM_MISMATCH' })
      )

      await expect(installed().downloadEraRelease('9.2.0')).rejects.toMatchObject({
        code: appUpdateErrorCodes.CHECKSUM_MISMATCH
      })
    })
  })

  it('is not available to the Cherry build', async () => {
    vi.stubGlobal('__APP_BRAND__', 'cherry')

    await expect(installed().downloadEraRelease('9.2.0')).rejects.toThrow()
    await expect(installed().listReleaseChoices()).rejects.toThrow()
    expect(requested).toEqual([])
  })
})
