// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UpdateInfo } from 'builder-util-runtime'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { cacheService } from '@data/CacheService'
import i18n from '@renderer/i18n/resolver'
import { DefaultSharedCache, DefaultUseCache } from '@shared/data/cache/cacheSchemas'
import { appUpdateErrorCodes } from '@shared/ipc/errors/appUpdate'
import { IpcError } from '@shared/ipc/errors/IpcError'

import { EraUpdateDialog } from '../EraUpdateDialog'

const request = vi.hoisted(() => vi.fn())

vi.unmock('@cherrystudio/ui')
vi.unmock('@data/CacheService')
vi.unmock('@data/hooks/useCache')
vi.mock('@renderer/ipc', () => ({ ipcApi: { request } }))

const RELEASE_PAGE = 'https://github.com/usunrise88/era-agent/releases/tag/era-v9.2.0'

const release = (version: string, extra: Record<string, unknown> = {}) => ({
  version,
  publishedAt: '2026-01-15T10:00:00Z',
  prerelease: false,
  notes: `- Invented change in ${version}`,
  pageUrl: RELEASE_PAGE,
  fileName: `Era-Agent-${version}-win-x64-portable.exe`,
  sizeBytes: 310 * 1024 * 1024,
  installable: true,
  ...extra
})

const offer: UpdateInfo = {
  version: '9.2.0',
  files: [{ url: 'setup.exe', sha512: '', size: 300 * 1024 * 1024 }],
  path: 'setup.exe',
  sha512: '',
  releaseDate: '2026-01-15T10:00:00Z',
  releaseNotes: '### Что изменилось в 9.2.0\n\n- Invented change in 9.2.0'
}

let portableDirectory: string | null
let ownDataFolder: boolean
let currentVersion: string
let releases: ReturnType<typeof release>[]
let download: () => Promise<{ tasksRunning: boolean }>

const calls = (route: string) => request.mock.calls.filter(([name]) => name === route)

function renderDialog(props: Partial<React.ComponentProps<typeof EraUpdateDialog>> = {}) {
  const onClose = vi.fn()
  const view = render(<EraUpdateDialog version="9.2.0" releaseInfo={offer} open onClose={onClose} {...props} />)
  return { ...view, onClose }
}

describe('EraUpdateDialog', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    vi.stubGlobal('__APP_RELEASE_VERSION__', '9.1.0')
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        ipcApi: { request, on: vi.fn(() => () => {}) },
        cache: { broadcastSync: vi.fn(), onSync: vi.fn(), getAllShared: vi.fn(async () => ({})) }
      }
    })
    cacheService.set('app.dist.update_state', { ...DefaultUseCache['app.dist.update_state'] })
    cacheService.setShared('app.dist.update_status', { ...DefaultSharedCache['app.dist.update_status'] })
    portableDirectory = null
    ownDataFolder = false
    currentVersion = '9.1.0'
    releases = [release('9.2.0'), release('9.1.0'), release('9.0.0')]
    download = async () => ({ tasksRunning: false })
    request.mockReset().mockImplementation(async (route: string) => {
      if (route === 'app.updater.releases.list') {
        return { currentVersion, portableDirectory, ownDataFolder, releases }
      }
      if (route === 'app.updater.release.download') return download()
      if (route === 'app.updater.upgrade_notes.get') {
        return { fromVersion: '9.1.0', toVersion: '9.2.0', historyStatus: 'unavailable', releases: [] }
      }
      return undefined
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows what changes, then downloads and installs only after a second click', async () => {
    const user = userEvent.setup()
    renderDialog()

    expect(await screen.findByText('you have 9.1.0 · 310 MB')).toBeInTheDocument()
    expect(screen.getByText('Invented change in 9.2.0')).toBeInTheDocument()
    expect(screen.queryByText(/Что изменилось в/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Download and install' }))
    expect(calls('app.updater.release.download')).toEqual([['app.updater.release.download', { version: '9.2.0' }]])
    expect(await screen.findByText('Downloaded and verified. Restart to install.')).toBeInTheDocument()
    expect(calls('app.updater.quit_and_install')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Restart' }))
    expect(calls('app.updater.quit_and_install')).toHaveLength(1)
  })

  it('shows the progress of a download that is already running, with a way to cancel it', async () => {
    cacheService.setShared('app.dist.update_status', {
      ...DefaultSharedCache['app.dist.update_status'],
      available: true,
      info: offer,
      downloading: true,
      downloadProgress: 25,
      downloadedBytes: 75 * 1024 * 1024,
      totalBytes: 300 * 1024 * 1024
    })
    const user = userEvent.setup()
    renderDialog()

    expect(await screen.findByText('75 MB of 300 MB')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '25')
    expect(screen.getByRole('button', { name: 'Downloading…' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Cancel download' }))

    expect(calls('app.updater.download.cancel')).toHaveLength(1)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download and install' })).toBeEnabled())
  })

  describe('portable', () => {
    beforeEach(() => {
      portableDirectory = 'C:\\EraAgent'
    })

    it('says where the new file goes and restarts from it once downloaded', async () => {
      const user = userEvent.setup()
      renderDialog()

      expect(await screen.findByText('C:\\EraAgent')).toBeInTheDocument()
      expect(screen.getByText('Era-Agent-9.2.0-win-x64-portable.exe will appear there.')).toBeInTheDocument()
      expect(screen.getByText('you have portable 9.1.0 · 310 MB')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Download and restart' }))

      await waitFor(() => expect(calls('app.updater.quit_and_install')).toHaveLength(1))
    })

    it('does not restart over running agent tasks', async () => {
      download = async () => ({ tasksRunning: true })
      const user = userEvent.setup()
      renderDialog()
      await user.click(await screen.findByRole('button', { name: 'Download and restart' }))

      expect(await screen.findByText(/restarting stops them/)).toBeInTheDocument()
      expect(calls('app.updater.quit_and_install')).toHaveLength(0)

      await user.click(screen.getByRole('button', { name: 'Restart' }))
      expect(calls('app.updater.quit_and_install')).toHaveLength(1)
    })

    it('does not restart a user who closed the window while it was downloading', async () => {
      let finish!: () => void
      download = () => new Promise((resolve) => (finish = () => resolve({ tasksRunning: false })))
      const user = userEvent.setup()
      const { rerender, onClose } = renderDialog()
      await user.click(await screen.findByRole('button', { name: 'Download and restart' }))
      await user.click(screen.getByRole('button', { name: 'Later' }))
      expect(onClose).toHaveBeenCalled()
      rerender(<EraUpdateDialog version="9.2.0" releaseInfo={offer} open={false} onClose={onClose} />)

      finish()

      await Promise.resolve()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(calls('app.updater.quit_and_install')).toHaveLength(0)
    })

    it('does not restart into an older version without a second confirmation', async () => {
      currentVersion = '9.2.0'
      const user = userEvent.setup()
      renderDialog({ version: '9.1.0', releaseInfo: null })

      await user.click(await screen.findByRole('button', { name: 'Download 9.1.0' }))

      expect(await screen.findByRole('button', { name: 'Restart' })).toBeInTheDocument()
      expect(calls('app.updater.quit_and_install')).toHaveLength(0)
    })
  })

  it('warns before going back and offers to cancel', async () => {
    currentVersion = '9.2.0'
    const user = userEvent.setup()
    const { onClose } = renderDialog({ version: '9.0.0', releaseInfo: null })

    expect(await screen.findByText('Go back to 9.0.0?')).toBeInTheDocument()
    expect(
      screen.getByText(
        'This is an older version. Data created in 9.2.0 is not converted back and may be read incorrectly.'
      )
    ).toBeInTheDocument()
    expect(
      screen.getByText('310 MB will be downloaded. Installation starts only after you confirm.')
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onClose).toHaveBeenCalled()
    expect(calls('app.updater.release.download')).toHaveLength(0)
  })

  it.each([
    { version: '0.4.1', own: true, warned: true },
    // The target version already keeps its data in the same folder.
    { version: '0.4.2', own: true, warned: false },
    // A not-yet-moved build shares its folders with the older version.
    { version: '0.4.1', own: false, warned: false }
  ])(
    'warns that data stays behind when going back to $version (own folder: $own)',
    async ({ version, own, warned }) => {
      currentVersion = '0.4.3'
      ownDataFolder = own
      releases = [release('0.4.3'), release(version)]
      renderDialog({ version, releaseInfo: null })

      expect(await screen.findByText(`Go back to ${version}?`)).toBeInTheDocument()
      await screen.findByText('310 MB will be downloaded. Installation starts only after you confirm.')
      expect(screen.queryByText(/is not carried over/) !== null).toBe(warned)
    }
  )

  // Portable keeps `data` across the rollback, so only what moved with the home folder is left behind.
  it('tells a portable user that chats and sign-in stay when going back', async () => {
    currentVersion = '0.4.3'
    ownDataFolder = true
    portableDirectory = 'C:\\EraAgent'
    releases = [release('0.4.3'), release('0.4.1')]
    renderDialog({ version: '0.4.1', releaseInfo: null })

    expect(await screen.findByText(/chats and sign-in in your data folder stay/)).toBeInTheDocument()
  })

  it.each([
    [appUpdateErrorCodes.CHECKSUM_MISMATCH, /checksum mismatch/],
    [appUpdateErrorCodes.NOT_WRITABLE, /cannot be written to/],
    [appUpdateErrorCodes.DOWNLOAD_FAILED, /Check the network/]
  ])('explains %s and links the release page', async (code, message) => {
    download = () => Promise.reject(new IpcError(code))
    const user = userEvent.setup()
    renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Download and install' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByRole('button', { name: 'Restart' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open release page' }))
    expect(request).toHaveBeenCalledWith('system.shell.open_website', RELEASE_PAGE)
  })

  it('stays quiet about a download the user cancelled', async () => {
    download = () => Promise.reject(new IpcError(appUpdateErrorCodes.CANCELLED))
    const user = userEvent.setup()
    renderDialog()
    await user.click(await screen.findByRole('button', { name: 'Download and install' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Download and install' })).toBeEnabled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends a version it cannot install to the release page', async () => {
    releases = [release('9.2.0', { installable: false })]
    renderDialog()

    expect(await screen.findByRole('button', { name: 'Open release page' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Download and install' })).not.toBeInTheDocument()
  })
})
