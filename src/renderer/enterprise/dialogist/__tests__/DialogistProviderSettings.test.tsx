import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PropsWithChildren, ReactElement } from 'react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DialogistAuthState } from '@shared/ipc/schemas/dialogist'

const openSettingsTabMock = vi.fn()

vi.mock('@renderer/services/mainWindowNavigation', () => ({
  openSettingsTab: (...args: unknown[]) => openSettingsTabMock(...args)
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))

import DialogistProviderSettings from '../DialogistProviderSettings'

const requestMock = vi.mocked(window.api.ipcApi.request)

function renderFresh(ui: ReactElement) {
  function Wrapper({ children }: PropsWithChildren) {
    return <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
  }
  return render(ui, { wrapper: Wrapper })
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

describe('DialogistProviderSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(window.api.ipcApi.on).mockReturnValue(() => undefined)
  })

  it('shows Dialogist sign-in CTA instead of any API key input when signed out', async () => {
    const user = userEvent.setup()
    requestMock.mockImplementation(async (route) => {
      if (route === 'dialogist.auth.get_state') return { ok: true, data: authState() }
      if (route === 'dialogist.auth.login') {
        return { ok: true, data: { outcome: 'signed-in', state: authState({ phase: 'signed-in' }) } }
      }
      return { ok: true, data: undefined }
    })

    const { container } = renderFresh(<DialogistProviderSettings />)

    expect(await screen.findByText('dialogist.provider.signed_out_title')).toBeInTheDocument()
    expect(container.querySelector('input')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'dialogist.provider.configure_in_profile' }))
    expect(openSettingsTabMock).toHaveBeenCalledWith('/settings/profile')

    await user.click(screen.getByRole('button', { name: 'dialogist.provider.sign_in_button' }))
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.auth.login', undefined))
  })

  it('shows signed-in organization, gateway URL, and refresh CTA', async () => {
    const user = userEvent.setup()
    const signedIn = authState({
      phase: 'signed-in',
      provisioningStatus: 'ready',
      provisioning: {
        ai_gateway: {
          enabled: true,
          base_url: 'https://sso.acme.internal/api/v1/ai/v1',
          default_model: 'qwen-max'
        },
        atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
        mcp: { enabled: false, url: null, oauth_metadata_url: null },
        installation: { id: 'inst-1', name: { en: 'Acme' }, portal_url: 'https://sso.acme.internal/portal' },
        profile: {
          sub: 'u1',
          email: 'alice@acme.internal',
          name: 'Alice',
          active_org: {
            id: 'org-1',
            name: 'Acme Corp',
            slug: 'acme',
            role: 'admin',
            status: 'active',
            suspend_reason: null
          },
          orgs: []
        },
        products: []
      }
    })

    requestMock.mockImplementation(async (route) => {
      if (route === 'dialogist.auth.get_state') return { ok: true, data: signedIn }
      if (route === 'dialogist.provisioning.refresh') return { ok: true, data: signedIn }
      return { ok: true, data: undefined }
    })

    renderFresh(<DialogistProviderSettings />)

    expect(await screen.findByText('Alice')).toBeInTheDocument()
    expect(screen.getByText('https://sso.acme.internal/api/v1/ai/v1')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'dialogist.provider.refresh_button' }))
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.provisioning.refresh', undefined))
  })
})
