import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PropsWithChildren, ReactElement } from 'react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Model } from '@shared/data/types/model'
import type { DialogistAuthState } from '@shared/ipc/schemas/dialogist'

import { DialogistAuthNotice } from '../DialogistAuthNotice'

const executeMock = vi.fn()
const requestMock = vi.mocked(window.api.ipcApi.request)

vi.mock('@renderer/hooks/command', () => ({
  useCommandRuntime: () => ({ execute: executeMock })
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))

function makeModel(providerId: string, modelId: string): Model {
  return {
    id: `${providerId}::${modelId}`,
    providerId,
    name: modelId,
    capabilities: [],
    supportsStreaming: true,
    isEnabled: true,
    isHidden: false
  }
}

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

describe('DialogistAuthNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(window.api.ipcApi.on).mockReturnValue(() => undefined)
  })

  it('shows sign-in notice when signed out with dialogist or missing model and triggers login / model picker', async () => {
    const user = userEvent.setup()
    requestMock.mockImplementation(async (route) => {
      if (route === 'dialogist.auth.get_state') return { ok: true, data: authState() }
      if (route === 'dialogist.auth.login') {
        return { ok: true, data: { outcome: 'signed-in', state: authState({ phase: 'signed-in' }) } }
      }
      return { ok: true, data: undefined }
    })

    renderFresh(<DialogistAuthNotice model={makeModel('dialogist', 'gpt-4.1')} />)

    expect(await screen.findByText('dialogist.chat.sign_in_required')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'chat.input.quota_notice.switch_model' }))
    expect(executeMock).toHaveBeenCalledWith('chat.model.select')

    await user.click(screen.getByRole('button', { name: 'dialogist.auth.sign_in_short' }))
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.auth.login', undefined))
  })

  it('hides sign-in notice when a non-Dialogist third-party model is active', async () => {
    requestMock.mockResolvedValue({ ok: true, data: authState() })

    renderFresh(<DialogistAuthNotice model={makeModel('openai', 'gpt-4o')} />)

    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.auth.get_state', undefined))
    expect(screen.queryByText('dialogist.chat.sign_in_required')).not.toBeInTheDocument()
  })

  it('shows suspended organization warning when signed in to a suspended org with Dialogist model', async () => {
    requestMock.mockResolvedValue({
      ok: true,
      data: authState({
        phase: 'signed-in',
        activeOrgId: 'org-1',
        provisioningStatus: 'ready',
        provisioning: {
          ai_gateway: { enabled: true, base_url: 'https://gw.example/v1', default_model: 'qwen-max' },
          atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
          mcp: { enabled: false, url: null, oauth_metadata_url: null },
          installation: { id: 'inst-1', name: { en: 'Acme' }, portal_url: 'https://id.example' },
          profile: {
            sub: 'u1',
            email: 'a@b.c',
            name: 'Alice',
            active_org: {
              id: 'org-1',
              name: 'Acme',
              slug: 'acme',
              role: 'member',
              status: 'suspended',
              suspend_reason: 'billing overdue'
            },
            orgs: []
          },
          products: []
        }
      })
    })

    renderFresh(<DialogistAuthNotice model={makeModel('dialogist', 'qwen-max')} />)

    expect(await screen.findByText('dialogist.chat.org_suspended_reason')).toBeInTheDocument()
  })
})
