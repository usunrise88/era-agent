/**
 * Runs the real electron-updater against an invented release feed: its built-in GitHub provider,
 * which installed builds up to 0.4.0 use, and the provider this fork adds for pre-releases and
 * for installing one chosen version.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { HttpError } from 'builder-util-runtime'
import { net } from 'electron'
import { AppUpdater } from 'electron-updater'
import type { AppAdapter } from 'electron-updater/out/AppAdapter'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { eraReleaseFeed } from '../EraReleaseProvider'
import { ERA_UPDATE_FEED } from '../releases'
import { apiReleases, type FakeRelease, githubPage } from './fakeReleaseFeed'

vi.mock('@main/utils/systemInfo', () => ({ generateUserAgent: () => 'test-user-agent' }))

const DOWNLOAD = 'https://github.com/usunrise88/era-agent/releases/download'

class FeedUpdater extends AppUpdater {
  constructor(adapter: AppAdapter) {
    super(undefined, adapter)
  }

  protected doDownloadUpdate(): Promise<string[]> {
    return Promise.reject(new Error('not under test'))
  }

  quitAndInstall(): never {
    throw new Error('not under test')
  }
}

describe('Era release feed', () => {
  let workDir: string
  let releases: FakeRelease[]

  beforeEach(() => {
    workDir = mkdtempSync(path.join(tmpdir(), 'era-feed-'))
    releases = [
      { version: '9.3.0-rc.1', prerelease: true },
      { version: '9.2.0' },
      { version: '9.1.0' },
      // Published before update metadata existed.
      { version: '9.0.0', updateInfo: false }
    ]
    vi.mocked(net.fetch).mockImplementation(async () => new Response(JSON.stringify(apiReleases(releases))))
  })

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true })
    vi.mocked(net.fetch).mockReset()
  })

  function createUpdater(
    installed: string,
    feed: Parameters<AppUpdater['setFeedURL']>[0],
    platform: NodeJS.Platform = 'win32'
  ) {
    const updater = new FeedUpdater({
      version: installed,
      name: 'era-agent',
      isPackaged: true,
      appUpdateConfigPath: path.join(workDir, 'app-update.yml'),
      userDataPath: workDir,
      baseCachePath: workDir,
      whenReady: async () => {},
      relaunch: () => {},
      quit: () => {},
      onQuit: () => {}
    })
    const internals = updater as unknown as { httpExecutor: unknown; _testOnlyOptions: unknown }
    internals.httpExecutor = {
      request: async (options: { protocol: string; hostname: string; path: string }) => {
        const page = githubPage(`${options.protocol}//${options.hostname}${options.path}`, releases)
        if (page === null) throw new HttpError(404)
        return page
      }
    }
    // The updater reads that platform's manifest, whatever machine runs this test.
    internals._testOnlyOptions = { platform }
    updater.logger = null
    updater.autoDownload = false
    updater.setFeedURL(feed)
    return updater
  }

  const resolveUrls = (updater: AppUpdater, version: string) => {
    const { info, provider } = (updater as any).updateInfoAndProvider
    const [file] = provider.resolveFiles(info)
    return { file, blockMaps: provider.getBlockMapFiles(file.url, updater.currentVersion.version, version) }
  }

  it('still serves the stable channel of installed builds, which read `era-v` tags', async () => {
    const updater = createUpdater('9.1.0', ERA_UPDATE_FEED)
    updater.allowPrerelease = false

    const result = await updater.checkForUpdates()

    expect(result?.updateInfo.version).toBe('9.2.0')
    expect(resolveUrls(updater, '9.2.0').file.url.href).toBe(`${DOWNLOAD}/era-v9.2.0/Era-Agent-9.2.0-win-x64-setup.exe`)
  })

  it('offers the newest release on the pre-release channel, including an rc', async () => {
    const updater = createUpdater('9.2.0', eraReleaseFeed())
    updater.allowPrerelease = true

    const result = await updater.checkForUpdates()

    expect(result?.isUpdateAvailable).toBe(true)
    expect(result?.updateInfo.version).toBe('9.3.0-rc.1')
    expect(result?.updateInfo.releaseNotes).toContain('Invented change in 9.3.0-rc.1')
    const { file } = resolveUrls(updater, '9.3.0-rc.1')
    expect(file.url.href).toBe(`${DOWNLOAD}/era-v9.3.0-rc.1/Era-Agent-9.3.0-rc.1-win-x64-setup.exe`)
    expect(file.info.sha512).toBeTruthy()
  })

  it('prefers a stable release that is newer than the last rc', async () => {
    releases = [{ version: '9.3.0' }, ...releases]

    const result = await createUpdater('9.2.0', eraReleaseFeed()).checkForUpdates()

    expect(result?.updateInfo.version).toBe('9.3.0')
  })

  it('skips a release whose update metadata is not uploaded yet', async () => {
    releases = [{ version: '9.4.0', updateInfo: false }, ...releases]

    const result = await createUpdater('9.2.0', eraReleaseFeed()).checkForUpdates()

    expect(result?.updateInfo.version).toBe('9.3.0-rc.1')
  })

  it('goes back to one chosen release, with block maps from both releases', async () => {
    const updater = createUpdater('9.2.0', eraReleaseFeed('9.1.0'))
    updater.allowDowngrade = true

    const result = await updater.checkForUpdates()

    expect(result?.isUpdateAvailable).toBe(true)
    const { blockMaps } = resolveUrls(updater, '9.1.0')
    expect(blockMaps.map((url: URL) => url.href)).toEqual([
      `${DOWNLOAD}/era-v9.2.0/Era-Agent-9.2.0-win-x64-setup.exe.blockmap`,
      `${DOWNLOAD}/era-v9.1.0/Era-Agent-9.1.0-win-x64-setup.exe.blockmap`
    ])
  })

  it('gives a Linux build the newest release that has Linux packages, never the Windows installer', async () => {
    releases = [{ version: '9.4.0' }, { version: '9.2.5', linux: true }, ...releases]
    const updater = createUpdater('9.2.0', eraReleaseFeed(), 'linux')

    const result = await updater.checkForUpdates()

    expect(result?.updateInfo.version).toBe('9.2.5')
    expect(resolveUrls(updater, '9.2.5').file.url.href).toBe(
      `${DOWNLOAD}/era-v9.2.5/Era-Agent-9.2.5-linux-x64.AppImage`
    )
  })

  it('does not downgrade unless asked to', async () => {
    const result = await createUpdater('9.2.0', eraReleaseFeed('9.1.0')).checkForUpdates()

    expect(result?.isUpdateAvailable).toBe(false)
  })

  it('reports that nothing is published rather than offering a draft or a foreign tag', async () => {
    releases = [
      { version: '9.5.0', draft: true },
      { version: '9.5.0', tag: 'v9.5.0' }
    ]

    await expect(createUpdater('9.2.0', eraReleaseFeed()).checkForUpdates()).rejects.toMatchObject({
      code: 'ERR_UPDATER_NO_PUBLISHED_VERSIONS'
    })
  })
})
