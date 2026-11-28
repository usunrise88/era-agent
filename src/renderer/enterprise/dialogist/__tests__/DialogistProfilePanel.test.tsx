import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PropsWithChildren, ReactElement } from 'react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DialogistAuthState, DialogistProvisioning } from '@shared/ipc/schemas/dialogist'

const openExternalWebsiteMock = vi.fn<(url: string) => Promise<void>>(async () => undefined)

vi.mock('@renderer/services/website', () => ({
  openExternalWebsite: (url: string) => openExternalWebsiteMock(url)
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string>) => (vars ? `${key}:${JSON.stringify(vars)}` : key)
  })
}))

import { DialogistProfilePanel } from '../DialogistProfilePanel'

const requestMock = vi.mocked(window.api.ipcApi.request)

function renderFresh(ui: ReactElement) {
  function Wrapper({ children }: PropsWithChildren) {
    return <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
  }
  return render(ui, { wrapper: Wrapper })
}

function sampleProvisioning(overrides: Partial<DialogistProvisioning> = {}): DialogistProvisioning {
  return {
    ai_gateway: {
      enabled: true,
      base_url: 'https://sso.acme.internal/api/v1/ai/v1',
      default_model: 'gpt-4.1-mini',
      context_window: 131072,
      max_output_tokens: 32768
    },
    atlas: {
      enabled: true,
      base_url: 'https://atlas.acme.internal',
      audience: 'atlas',
      token_endpoint: 'https://sso.acme.internal/api/v1/agent/token',
      state: 'active',
      roles: ['editor']
    },
    mcp: {
      enabled: true,
      url: 'https://mcp.acme.internal/sse',
      oauth_metadata_url: null
    },
    installation: {
      id: 'inst-1',
      name: { en: 'Acme' },
      portal_url: 'https://sso.acme.internal/portal'
    },
    profile: {
      sub: 'usr-1',
      email: 'alice@acme.internal',
      name: 'Alice Admin',
      active_org: {
        id: 'org-1',
        name: 'Acme Alpha',
        slug: 'alpha',
        role: 'admin',
        status: 'active',
        suspend_reason: null
      },
      orgs: [
        { id: 'org-1', name: 'Acme Alpha', slug: 'alpha', role: 'admin', status: 'active', suspend_reason: null },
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

describe('DialogistProfilePanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(window.api.ipcApi.on).mockReturnValue(() => undefined)
  })

  it('validates custom issuer URL, starts login, and supports cancelling while authorizing', async () => {
    const user = userEvent.setup()
    let resolveLogin!: (value: { ok: true; data: unknown }) => void
    const pendingLogin = new Promise<{ ok: true; data: unknown }>((resolve) => {
      resolveLogin = resolve
    })

    requestMock.mockImplementation(async (route) => {
      if (route === 'dialogist.auth.get_state') return { ok: true, data: authState() }
      if (route === 'dialogist.auth.set_issuer') {
        return { ok: true, data: authState({ issuerUrl: 'https://sso.acme.internal' }) }
      }
      if (route === 'dialogist.auth.login') return pendingLogin
      if (route === 'dialogist.auth.cancel_login') return { ok: true, data: authState({ phase: 'signed-out' }) }
      return { ok: true, data: undefined }
    })

    renderFresh(<DialogistProfilePanel />)

    const input = await screen.findByLabelText('dialogist.auth.issuer_label')
    await user.clear(input)
    await user.type(input, 'ftp://bad-issuer')
    await user.click(screen.getByRole('button', { name: 'dialogist.auth.sign_in_button' }))

    expect(screen.getByRole('alert')).toHaveTextContent('dialogist.auth.invalid_issuer')
    expect(requestMock).not.toHaveBeenCalledWith('dialogist.auth.login', expect.anything())

    await user.clear(input)
    await user.type(input, 'https://sso.acme.internal')
    await user.click(screen.getByRole('button', { name: 'dialogist.auth.sign_in_button' }))

    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith('dialogist.auth.login', { issuerUrl: 'https://sso.acme.internal' })
    )

    await user.click(await screen.findByRole('button', { name: 'common.cancel' }))
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.auth.cancel_login', undefined))

    resolveLogin({ ok: true, data: { outcome: 'cancelled', state: authState() } })
  })

  it('renders signed-in user profile, provisioning rows, portal link, and logout confirmation', async () => {
    const user = userEvent.setup()
    const signedIn = authState({
      phase: 'signed-in',
      issuerUrl: 'https://sso.acme.internal',
      activeOrgId: 'org-1',
      provisioningStatus: 'ready',
      provisioning: sampleProvisioning()
    })

    requestMock.mockImplementation(async (route) => {
      if (route === 'dialogist.auth.get_state') return { ok: true, data: signedIn }
      if (route === 'dialogist.provisioning.refresh') return { ok: true, data: signedIn }
      if (route === 'dialogist.auth.logout')
        return { ok: true, data: authState({ issuerUrl: 'https://sso.acme.internal' }) }
      return { ok: true, data: undefined }
    })

    renderFresh(<DialogistProfilePanel />)

    expect(await screen.findByText('Alice Admin')).toBeInTheDocument()
    expect(screen.getByText('AA')).toBeInTheDocument()
    expect(screen.getByText('alice@acme.internal')).toBeInTheDocument()
    expect(screen.getByText('https://sso.acme.internal/api/v1/ai/v1')).toBeInTheDocument()
    expect(screen.getByText('https://atlas.acme.internal')).toBeInTheDocument()
    expect(screen.getByText('https://mcp.acme.internal/sse')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'dialogist.provisioning.refresh' }))
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.provisioning.refresh', undefined))

    await user.click(screen.getByRole('button', { name: 'dialogist.profile.open_portal' }))
    expect(openExternalWebsiteMock).toHaveBeenCalledWith('https://sso.acme.internal/portal')

    await user.click(screen.getByRole('button', { name: 'dialogist.auth.logout' }))
    expect(screen.getByText('dialogist.auth.logout_confirm_title')).toBeInTheDocument()
    const confirmButtons = screen.getAllByRole('button', { name: 'dialogist.auth.logout' })
    await user.click(confirmButtons[confirmButtons.length - 1])
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.auth.logout', undefined))
  })
})
