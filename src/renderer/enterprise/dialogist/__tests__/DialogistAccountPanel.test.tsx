import '@testing-library/jest-dom/vitest'
import { MockUsePreferenceUtils } from '@test-mocks/renderer/usePreference'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PropsWithChildren, ReactElement } from 'react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DialogistAuthState, DialogistProvisioning } from '@shared/ipc/schemas/dialogist'

const openExternalWebsiteMock = vi.fn<(url: string) => Promise<void>>(async () => undefined)

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))
vi.mock('@renderer/services/website', () => ({
  openExternalWebsite: (url: string) => openExternalWebsiteMock(url)
}))
vi.mock('@renderer/services/mainWindowNavigation', () => ({ openSettingsTab: vi.fn() }))
vi.mock('@renderer/hooks/useAvatar', () => ({ default: () => '' }))
vi.mock('@renderer/components/layout/AppearanceMenu', () => ({ AppearanceMenu: () => null }))
vi.mock('@renderer/components/NotificationCenter', () => ({ NotificationCenterButton: () => null }))
vi.mock('@renderer/components/command', () => ({ CommandShortcut: () => null }))
vi.mock('@renderer/components/Avatar/AvatarGlyph', () => ({ NeutralAvatarGlyph: () => null }))

import { DialogistAccountPanel } from '../DialogistAccountPanel'

const requestMock = vi.mocked(window.api.ipcApi.request)

function renderFresh(ui: ReactElement) {
  function Wrapper({ children }: PropsWithChildren) {
    return <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
  }
  return render(ui, { wrapper: Wrapper })
}

function sampleProvisioning(overrides: Partial<DialogistProvisioning> = {}): DialogistProvisioning {
  return {
    ai_gateway: { enabled: true, base_url: 'https://sso.acme.internal/api/v1/ai/v1', default_model: 'gpt-4.1-mini' },
    atlas: {
      enabled: true,
      base_url: 'https://atlas.acme.internal',
      audience: 'atlas',
      token_endpoint: null,
      state: 'active',
      roles: ['editor']
    },
    mcp: { enabled: true, url: 'https://mcp.acme.internal/sse', oauth_metadata_url: null },
    installation: { id: 'inst-1', name: { en: 'Acme' }, portal_url: 'https://sso.acme.internal/portal' },
    profile: {
      sub: 'usr-1',
      email: 'alice@acme.internal',
      name: 'Alice Admin',
      active_org: {
        id: 'org-1',
        name: 'Acme Corp',
        slug: 'acme',
        role: 'admin',
        status: 'active',
        suspend_reason: null
      },
      orgs: [
        { id: 'org-1', name: 'Acme Corp', slug: 'acme', role: 'admin', status: 'active', suspend_reason: null },
        { id: 'org-2', name: 'Acme Beta', slug: 'beta', role: 'member', status: 'active', suspend_reason: null }
      ]
    },
    products: [],
    ...overrides
  }
}

function authState(overrides: Partial<DialogistAuthState> = {}): DialogistAuthState {
  return {
    phase: 'signed-out',
    issuerUrl: 'https://id.dialogist.cc',
    activeOrgId: null,
    expiresAt: null,
    provisioningStatus: 'idle',
    provisioningError: null,
    lastSyncedAt: null,
    provisioning: null,
    ...overrides
  }
}

describe('DialogistAccountPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    MockUsePreferenceUtils.resetMocks()
    MockUsePreferenceUtils.setPreferenceValue('app.user.name', 'Local nickname')
    vi.mocked(window.api.ipcApi.on).mockReturnValue(() => undefined)
  })

  it('shows the provisioning name and organization', async () => {
    requestMock.mockResolvedValue({
      ok: true,
      data: authState({
        phase: 'signed-in',
        provisioningStatus: 'ready',
        provisioning: sampleProvisioning()
      })
    })

    renderFresh(<DialogistAccountPanel />)

    expect(await screen.findByText('Alice Admin')).toBeInTheDocument()
    expect(screen.getByText('Acme Corp · admin')).toBeInTheDocument()
    // The org row also surfaces the organization name.
    expect(screen.getAllByText('Acme Corp').length).toBeGreaterThan(0)
  })

  it('falls back to the email when the provisioning profile has no name', async () => {
    requestMock.mockResolvedValue({
      ok: true,
      data: authState({
        phase: 'signed-in',
        provisioningStatus: 'ready',
        provisioning: sampleProvisioning({
          profile: { ...sampleProvisioning().profile, name: '', email: 'alice@acme.internal' }
        })
      })
    })

    renderFresh(<DialogistAccountPanel />)

    expect(await screen.findByText('alice@acme.internal')).toBeInTheDocument()
    expect(screen.queryByText('Local nickname')).not.toBeInTheDocument()
  })

  it('falls back to the first org when active_org is empty', async () => {
    requestMock.mockResolvedValue({
      ok: true,
      data: authState({
        phase: 'signed-in',
        provisioningStatus: 'ready',
        provisioning: sampleProvisioning({
          profile: {
            ...sampleProvisioning().profile,
            active_org: null
          }
        })
      })
    })

    renderFresh(<DialogistAccountPanel />)

    expect(await screen.findByText('Acme Corp · admin')).toBeInTheDocument()
  })

  it('shows the local name and a Dialogist subtitle while provisioning is loading', async () => {
    requestMock.mockResolvedValue({
      ok: true,
      data: authState({ phase: 'signed-in', provisioningStatus: 'loading' })
    })

    renderFresh(<DialogistAccountPanel />)

    expect(await screen.findByText('Local nickname')).toBeInTheDocument()
    expect(screen.getByText('provider.dialogist')).toBeInTheDocument()
  })

  it('shows a short reason and a refresh action when provisioning errors', async () => {
    requestMock.mockResolvedValue({
      ok: true,
      data: authState({ phase: 'signed-in', provisioningStatus: 'error', provisioningError: 'boom' })
    })

    const user = userEvent.setup()
    renderFresh(<DialogistAccountPanel />)

    expect(await screen.findByText('dialogist.provisioning.status_error')).toBeInTheDocument()
    const refresh = screen.getByRole('button', { name: 'dialogist.provisioning.refresh' })
    expect(refresh).toBeInTheDocument()

    requestMock.mockClear()
    await user.click(refresh)
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.provisioning.refresh', undefined))
  })

  it('opens the portal from the provisioning document', async () => {
    requestMock.mockResolvedValue({
      ok: true,
      data: authState({
        phase: 'signed-in',
        provisioningStatus: 'ready',
        provisioning: sampleProvisioning()
      })
    })

    const user = userEvent.setup()
    renderFresh(<DialogistAccountPanel />)

    await screen.findByText('Alice Admin')
    await user.click(screen.getByRole('button', { name: 'dialogist.profile.open_portal' }))
    expect(openExternalWebsiteMock).toHaveBeenCalledWith('https://sso.acme.internal/portal')
  })
})
