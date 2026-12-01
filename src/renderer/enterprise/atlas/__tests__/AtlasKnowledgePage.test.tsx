import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PropsWithChildren, ReactElement } from 'react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AtlasKnowledgeBaseSummary, AtlasStatus } from '@shared/ipc/schemas/atlas'
import type { DialogistAuthState, DialogistProvisioning } from '@shared/ipc/schemas/dialogist'

const openSmartMiniApp = vi.fn()

vi.mock('@renderer/hooks/useMiniAppPopup', () => ({
  useMiniAppPopup: () => ({ openSmartMiniApp })
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
    i18n: { language: 'en' }
  })
}))

import AtlasKnowledgePage from '../AtlasKnowledgePage'

const requestMock = vi.mocked(window.api.ipcApi.request)

function renderFresh(ui: ReactElement) {
  function Wrapper({ children }: PropsWithChildren) {
    return <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
  }
  return render(ui, { wrapper: Wrapper })
}

function sampleProvisioning(atlasEnabled = true): DialogistProvisioning {
  return {
    installation: { id: 'inst-1', name: { en: 'Acme' }, portal_url: 'https://id.dialogist.cc' },
    profile: {
      sub: 'usr-1',
      email: 'anna@acme.test',
      name: 'Anna',
      active_org: { id: 'org-1', slug: 'acme', name: 'Acme', role: 'member', status: 'active' },
      orgs: [{ id: 'org-1', slug: 'acme', name: 'Acme', role: 'member', status: 'active' }]
    },
    ai_gateway: { enabled: true, base_url: 'https://gw.acme.test/v1', default_model: 'qwen-3.8-27b' },
    atlas: {
      enabled: atlasEnabled,
      base_url: atlasEnabled ? 'https://atlas.acme.test' : null,
      audience: 'atlas',
      token_endpoint: 'https://id.dialogist.cc/api/v1/agent/token',
      state: atlasEnabled ? 'ready' : null,
      roles: ['member']
    },
    mcp: { enabled: false, url: null, oauth_metadata_url: null },
    // The web interface lives elsewhere than the API at `atlas.base_url`.
    products: [{ id: 'atlas', name: { en: 'Atlas' }, url: 'https://web.acme.test/atlas/', roles: [], state: 'ready' }]
  }
}

function authState(phase: DialogistAuthState['phase'], atlasEnabled = true): DialogistAuthState {
  return {
    phase,
    issuerUrl: 'https://id.dialogist.cc',
    activeOrgId: phase === 'signed-in' ? 'org-1' : null,
    expiresAt: phase === 'signed-in' ? Date.now() + 600_000 : null,
    provisioningStatus: phase === 'signed-in' ? 'ready' : 'idle',
    provisioningError: null,
    lastSyncedAt: null,
    provisioning: phase === 'signed-in' ? sampleProvisioning(atlasEnabled) : null
  }
}

describe('AtlasKnowledgePage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(window.api.ipcApi.on).mockReturnValue(() => undefined)
  })

  it('shows Dialogist sign-in prompt when signed out', async () => {
    const user = userEvent.setup()
    requestMock.mockImplementation(async (route) => {
      if (route === 'dialogist.auth.get_state') return { ok: true, data: authState('signed-out') }
      if (route === 'dialogist.auth.login') {
        return { ok: true, data: { outcome: 'cancelled', state: authState('signed-out') } }
      }
      return { ok: true, data: undefined }
    })

    renderFresh(<AtlasKnowledgePage onBaseIdChange={vi.fn()} />)

    expect(await screen.findByTestId('atlas-signed-out')).toBeInTheDocument()
    expect(screen.getByText('atlas.auth.signed_out_title')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'dialogist.auth.sign_in_button' }))
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.auth.login', undefined))
  })

  it('renders organization knowledge bases and opens their Atlas web pages in Era tabs', async () => {
    const user = userEvent.setup()
    const status: AtlasStatus = {
      enabled: true,
      signedIn: true,
      baseUrl: 'https://atlas.acme.test',
      domainId: 'dom-1',
      orgName: 'Acme',
      limits: {
        max_file_size_mb: 100,
        max_sources_per_domain: 1000,
        default_top_k: 8,
        default_ocr_mode: 'digital',
        supported_extensions: ['.pdf', '.md']
      }
    }
    const kb: AtlasKnowledgeBaseSummary = {
      id: 'kb-1',
      domain_id: 'dom-1',
      name: 'Engineering Docs',
      description: 'Internal architecture specs',
      status: 'active',
      active: true,
      chunking_strategy: 'flat',
      ocr_mode: 'digital',
      chunk_count: 140,
      created_at: '2026-11-28T10:00:00Z',
      updated_at: '2026-11-28T10:05:00Z',
      source_count: 4,
      sources_by_status: { ready: 3, processing: 1 },
      active_jobs: 1,
      indexing_progress_pct: 75,
      indexing_state: 'indexing'
    }

    requestMock.mockImplementation(async (route) => {
      if (route === 'dialogist.auth.get_state') return { ok: true, data: authState('signed-in', true) }
      if (route === 'atlas.status') return { ok: true, data: status }
      if (route === 'atlas.kb.list') {
        return { ok: true, data: { items: [kb], total: 1, limit: 100, offset: 0 } }
      }
      if (route === 'atlas.sources.list') {
        return { ok: true, data: { items: [], total: 0, limit: 100, offset: 0 } }
      }
      if (route === 'atlas.kb.indexing_status') {
        return {
          ok: true,
          data: {
            knowledge_base_id: 'kb-1',
            total_sources: 4,
            sources_by_status: { ready: 3, processing: 1 },
            progress_pct: 75,
            active_jobs: 1,
            errors: []
          }
        }
      }
      return { ok: true, data: undefined }
    })

    renderFresh(<AtlasKnowledgePage onBaseIdChange={vi.fn()} />)

    expect(await screen.findByRole('heading', { name: 'Engineering Docs' })).toBeInTheDocument()
    expect(screen.getAllByText('atlas.indexing.in_progress:{"pct":75}').length).toBeGreaterThanOrEqual(1)

    const [listButton, baseButton] = screen.getAllByRole('button', { name: 'atlas.actions.open_webui' })
    await user.click(listButton)
    await user.click(baseButton)

    expect(openSmartMiniApp.mock.calls.map(([app]) => [app.appId, app.url])).toEqual([
      ['dialogist-product-atlas', 'https://web.acme.test/atlas/kbs'],
      ['dialogist-product-atlas', 'https://web.acme.test/atlas/kb/kb-1']
    ])
    expect(requestMock).not.toHaveBeenCalledWith('system.shell.open_external_website', expect.anything())
  })
})
