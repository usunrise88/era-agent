// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UpdateInfo } from 'builder-util-runtime'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { cacheService } from '@data/CacheService'
import i18n from '@renderer/i18n/resolver'
import { DefaultSharedCache, DefaultUseCache } from '@shared/data/cache/cacheSchemas'

import { EraUpdateCard } from '../EraUpdateCard'

const showDialog = vi.hoisted(() => vi.fn())

vi.unmock('@cherrystudio/ui')
vi.unmock('@data/CacheService')
vi.unmock('@data/hooks/useCache')
vi.mock('@renderer/ipc', () => ({ ipcApi: { request: vi.fn() } }))
vi.mock('@renderer/components/UpdateDialogPopup', () => ({ default: { show: showDialog } }))

const offer = (version: string): UpdateInfo => ({
  version,
  files: [],
  path: '',
  sha512: '',
  releaseDate: '2026-01-15T10:00:00Z',
  releaseNotes: `### Что изменилось в ${version}\n\n- Invented \`@thing\` arrived\n- Second`
})

const publish = (info: UpdateInfo) =>
  act(() =>
    cacheService.setShared('app.dist.update_status', {
      ...DefaultSharedCache['app.dist.update_status'],
      available: true,
      info
    })
  )

describe('EraUpdateCard', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    vi.stubGlobal('__APP_RELEASE_VERSION__', '9.1.0')
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        ipcApi: { request: vi.fn(), on: vi.fn(() => () => {}) },
        cache: { broadcastSync: vi.fn(), onSync: vi.fn(), getAllShared: vi.fn(async () => ({})) }
      }
    })
    cacheService.set('app.dist.update_state', { ...DefaultUseCache['app.dist.update_state'] })
    cacheService.setShared('app.dist.update_status', { ...DefaultSharedCache['app.dist.update_status'] })
    showDialog.mockReset()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('announces a newer version with the first line of its notes', () => {
    render(<EraUpdateCard />)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()

    publish(offer('9.2.0'))

    expect(screen.getByRole('region', { name: 'Version 9.2.0 is out' })).toBeInTheDocument()
    expect(screen.getByText('Invented @thing arrived')).toBeInTheDocument()
  })

  it('stays away after Later, and returns for the version after that', async () => {
    const user = userEvent.setup()
    render(<EraUpdateCard />)
    publish(offer('9.2.0'))

    await user.click(screen.getByRole('button', { name: 'Later' }))
    expect(screen.queryByRole('region')).not.toBeInTheDocument()

    publish(offer('9.2.0'))
    expect(screen.queryByRole('region')).not.toBeInTheDocument()

    publish(offer('9.3.0'))
    expect(screen.getByRole('region', { name: 'Version 9.3.0 is out' })).toBeInTheDocument()
  })

  it.each(['Update', "What's new"])('opens the update window from %s', async (name) => {
    const user = userEvent.setup()
    render(<EraUpdateCard />)
    publish(offer('9.2.0'))

    await user.click(screen.getByRole('button', { name }))

    await waitFor(() => expect(showDialog).toHaveBeenCalledWith({ releaseInfo: offer('9.2.0') }))
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('does not announce an older version the user is going back to', () => {
    render(<EraUpdateCard />)

    publish(offer('9.0.0'))

    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })
})
