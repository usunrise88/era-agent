// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@renderer/i18n/resolver'
import { DefaultSharedCache, DefaultUseCache } from '@shared/data/cache/cacheSchemas'

import { EraReleaseList } from '../EraReleaseList'
import { EraUpdateStatus } from '../EraUpdateStatus'

const mocks = vi.hoisted(() => ({ request: vi.fn(), showDialog: vi.fn() }))

vi.unmock('@cherrystudio/ui')
vi.mock('@renderer/ipc', () => ({ ipcApi: { request: mocks.request } }))
vi.mock('@renderer/components/UpdateDialogPopup', () => ({ default: { show: mocks.showDialog } }))

const release = (version: string, extra: Record<string, unknown> = {}) => ({
  version,
  publishedAt: '2024-03-05T12:00:00Z',
  prerelease: false,
  notes: '- Invented',
  pageUrl: `https://github.com/usunrise88/era-agent/releases/tag/era-v${version}`,
  fileName: 'file.exe',
  sizeBytes: 1,
  installable: true,
  ...extra
})

const row = (version: string) => screen.getByText(version).closest('li')!

describe('Era update settings', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.request.mockImplementation(async (route: string) =>
      route === 'app.updater.releases.list'
        ? {
            currentVersion: '9.1.0',
            portableDirectory: null,
            releases: [
              release('9.2.0-rc.1', { prerelease: true, publishedAt: new Date().toISOString() }),
              release('9.1.0'),
              release('9.0.0'),
              release('8.0.0', { installable: false })
            ]
          }
        : undefined
    )
  })

  afterEach(cleanup)

  describe('version list', () => {
    it('marks the installed version and names the direction of every other one', async () => {
      render(<EraReleaseList />)
      await screen.findByText('9.1.0')

      expect(within(row('9.1.0')).getByText('Installed')).toBeInTheDocument()
      expect(within(row('9.1.0')).queryByRole('button')).not.toBeInTheDocument()
      expect(within(row('9.2.0-rc.1')).getByRole('button', { name: 'Install' })).toBeInTheDocument()
      expect(within(row('9.2.0-rc.1')).getByText('today')).toBeInTheDocument()
      expect(within(row('9.0.0')).getByRole('button', { name: 'Go back' })).toBeInTheDocument()
      expect(within(row('9.0.0')).getByText('March 5, 2024')).toBeInTheDocument()
    })

    it('opens the update window for the chosen version instead of downloading right away', async () => {
      const user = userEvent.setup()
      render(<EraReleaseList />)
      await screen.findByText('9.0.0')

      await user.click(within(row('9.0.0')).getByRole('button', { name: 'Go back' }))

      await waitFor(() => expect(mocks.showDialog).toHaveBeenCalledWith({ releaseInfo: null, eraVersion: '9.0.0' }))
      expect(mocks.request).toHaveBeenCalledTimes(1)
    })

    it('sends a release it cannot install to its page', async () => {
      const user = userEvent.setup()
      render(<EraReleaseList />)
      await screen.findByText('8.0.0')

      await user.click(within(row('8.0.0')).getByRole('button', { name: 'Open' }))

      expect(mocks.request).toHaveBeenLastCalledWith(
        'system.shell.open_website',
        'https://github.com/usunrise88/era-agent/releases/tag/era-v8.0.0'
      )
    })

    it('offers a retry when the list does not load', async () => {
      mocks.request.mockRejectedValueOnce(new Error('offline'))
      const user = userEvent.setup()
      render(<EraReleaseList />)

      await user.click(await screen.findByRole('button', { name: 'Retry' }))

      expect(await screen.findByText('9.0.0')).toBeInTheDocument()
    })
  })

  describe('status line', () => {
    const base = { ...DefaultSharedCache['app.dist.update_status'], ...DefaultUseCache['app.dist.update_state'] }
    const info = { version: '9.2.0' } as never

    it.each([
      [{ checking: true }, 'Checking for updates…'],
      [{ available: true, info }, 'Version 9.2.0 is available'],
      [{ available: true, info, downloading: true, downloadProgress: 41.7 }, 'Downloading 9.2.0 — 41%'],
      [{ available: true, info, downloaded: true }, 'Version 9.2.0 is downloaded — restart to install'],
      [{ checkedAt: Date.now() }, 'You have the latest version · checked just now'],
      [{ checkedAt: Date.now() - 3 * 60 * 60 * 1000 }, 'You have the latest version · checked 3 hours ago'],
      [{ checkedAt: Date.now(), lastErrorKey: 'settings.about.updateError' as const }, 'Update error']
    ])('describes %o', (state, text) => {
      render(<EraUpdateStatus state={{ ...base, ...state }} />)

      expect(screen.getByRole('status')).toHaveTextContent(text)
    })

    it('says nothing before the first check', () => {
      render(<EraUpdateStatus state={base} />)

      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
  })
})
