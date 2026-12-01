import '@testing-library/jest-dom/vitest'
import { MockUsePreferenceUtils } from '@test-mocks/renderer/usePreference'
import { cleanup, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import DataSettings from '../DataSettings'

const search = vi.hoisted(() => ({ panel: 'nutstore' }))

vi.mock('@tanstack/react-router', () => ({
  getRouteApi: () => ({ useSearch: () => search }),
  useNavigate: () => vi.fn()
}))
vi.mock('../BasicDataSettings', () => ({ default: () => <div>basic panel</div> }))
vi.mock('../NutstoreSettings', () => ({ default: () => <div>nutstore panel</div> }))
vi.mock('../WebDavSettings', () => ({ default: () => <div>webdav panel</div> }))

// Nutstore's sign-in comes back over cherrystudio://, which Era leaves to Cherry Studio.
describe('DataSettings Nutstore panel in Era', () => {
  beforeEach(async () => {
    await i18next.changeLanguage('en-us')
    vi.stubGlobal('__APP_BRAND__', 'era')
    MockUsePreferenceUtils.resetMocks()
  })

  afterEach(cleanup)

  it('offers no sign-in that could not return, and shows WebDAV for an old link to it', async () => {
    MockUsePreferenceUtils.setPreferenceValue('data.backup.nutstore.token', '')
    render(<DataSettings />)

    expect(await screen.findByText('webdav panel')).toBeInTheDocument()
    expect(screen.queryByText('Nutstore')).not.toBeInTheDocument()
  })

  it('keeps the panel for an account connected earlier', async () => {
    MockUsePreferenceUtils.setPreferenceValue('data.backup.nutstore.token', 'invented-token')
    render(<DataSettings />)

    expect(await screen.findByText('nutstore panel')).toBeInTheDocument()
    expect(screen.getByText('Nutstore')).toBeInTheDocument()
  })
})
