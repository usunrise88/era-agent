import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  shell: { openExternal: vi.fn() }
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { MockApplicationUtils } from '@test-mocks/main/application'

import { BaseService } from '@main/core/lifecycle'
import type { DialogistAuthState } from '@shared/ipc/schemas/dialogist'

import { AtlasKnowledgeService } from '../AtlasKnowledgeService'

describe('AtlasKnowledgeService', () => {
  let state: DialogistAuthState
  let getProductToken: ReturnType<typeof vi.fn>
  let sessionChangedListener: ((payload: { signedIn: boolean; orgSwitched?: boolean }) => void) | null

  beforeEach(() => {
    BaseService.resetInstances()
    MockApplicationUtils.resetServices()
    sessionChangedListener = null

    state = {
      phase: 'signed-in',
      issuerUrl: 'https://id.dialogist.cc',
      activeOrgId: 'org-1',
      expiresAt: Date.now() + 600_000,
      provisioningStatus: 'ready',
      provisioningError: null,
      lastSyncedAt: Date.now(),
      provisioning: {
        installation: { id: 'inst-1', name: { en: 'Acme' }, portal_url: 'https://id.dialogist.cc' },
        profile: {
          sub: 'usr-1',
          name: 'Anna',
          email: 'anna@acme.test',
          active_org: { id: 'org-1', slug: 'acme', name: 'Acme', role: 'member', status: 'active' },
          orgs: [{ id: 'org-1', slug: 'acme', name: 'Acme', role: 'member', status: 'active' }]
        },
        ai_gateway: { enabled: true, base_url: 'https://gw.acme.test/v1', default_model: 'qwen-3.8-27b' },
        atlas: {
          enabled: true,
          base_url: 'https://atlas.acme.test',
          audience: 'atlas',
          token_endpoint: 'https://id.dialogist.cc/api/v1/agent/token',
          state: 'ready',
          roles: ['member']
        },
        mcp: { enabled: false, url: null, oauth_metadata_url: null },
        products: []
      }
    }

    getProductToken = vi.fn(async () => 'atlas-jwt-token')
    MockApplicationUtils.setService('DialogistAuthService', {
      getState: () => state,
      getProductToken,
      onSessionChanged: (cb: (payload: { signedIn: boolean; orgSwitched?: boolean }) => void) => {
        sessionChangedListener = cb
        return { dispose: vi.fn() }
      },
      onStateChanged: () => ({ dispose: vi.fn() })
    })
    MockApplicationUtils.setService('DialogistProvisioningService', {
      refresh: vi.fn(async () => state)
    })
  })

  afterEach(() => {
    MockApplicationUtils.resetServices()
  })

  it('caches /me per organization, clears cache on org switch, and opens Atlas web UI dynamically', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === 'https://atlas.acme.test/api/v1/me') {
        return new Response(
          JSON.stringify({
            id: 'u1',
            username: 'anna@acme.test',
            role: 'member',
            domain_id: 'dom-acme',
            auth_source: 'sso',
            limits: {
              max_file_size_mb: 100,
              max_sources_per_domain: 1000,
              default_top_k: 8,
              default_ocr_mode: 'digital',
              supported_extensions: ['.pdf', '.md']
            }
          }),
          { status: 200 }
        )
      }
      if (url === 'https://atlas.globex.test/api/v1/me') {
        return new Response(
          JSON.stringify({
            id: 'u1',
            username: 'anna@acme.test',
            role: 'member',
            domain_id: 'dom-globex',
            auth_source: 'sso'
          }),
          { status: 200 }
        )
      }
      return new Response('Not found', { status: 404 })
    })
    const openExternal = vi.fn(async () => undefined)

    const service = new AtlasKnowledgeService({ fetchFn, openExternal })
    await service._doInit()

    const status1 = await service.getStatus()
    expect(status1).toMatchObject({
      enabled: true,
      signedIn: true,
      baseUrl: 'https://atlas.acme.test',
      domainId: 'dom-acme',
      orgName: 'Acme'
    })

    // Second getMe hits in-memory cache for org-1.
    await service.getMe()
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(getProductToken).toHaveBeenCalledWith('atlas', undefined, undefined)

    // Switching organization clears cache and uses new base_url.
    state = {
      ...state,
      activeOrgId: 'org-2',
      provisioning: {
        ...state.provisioning!,
        atlas: { ...state.provisioning!.atlas, base_url: 'https://atlas.globex.test' }
      }
    }
    sessionChangedListener?.({ signedIn: true, orgSwitched: true })

    const me2 = await service.getMe()
    expect(me2.domain_id).toBe('dom-globex')
    expect(fetchFn).toHaveBeenCalledTimes(2)

    await service.openWebUi()
    expect(openExternal).toHaveBeenCalledWith('https://atlas.globex.test')
  })

  it('reports signed-out and disabled states cleanly without calling Atlas HTTP endpoints', async () => {
    const fetchFn = vi.fn()
    const service = new AtlasKnowledgeService({ fetchFn })
    await service._doInit()

    state = { ...state, phase: 'signed-out', provisioning: null }
    expect(await service.getStatus()).toMatchObject({ enabled: false, signedIn: false, baseUrl: null })

    state = {
      ...state,
      phase: 'signed-in',
      provisioning: {
        installation: { id: 'inst-1', name: { en: 'Acme' }, portal_url: 'https://id.dialogist.cc' },
        profile: {
          sub: 'usr-1',
          name: 'Anna',
          email: 'anna@acme.test',
          active_org: { id: 'org-1', slug: 'acme', name: 'Acme', role: 'member', status: 'active' },
          orgs: []
        },
        ai_gateway: { enabled: true, base_url: 'https://gw.acme.test/v1', default_model: 'qwen-3.8-27b' },
        atlas: { enabled: false, base_url: null, audience: 'atlas', token_endpoint: null, state: null, roles: [] },
        mcp: { enabled: false, url: null, oauth_metadata_url: null },
        products: []
      }
    }
    expect(await service.getStatus()).toMatchObject({ enabled: false, signedIn: true, orgName: 'Acme' })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  describe('assertKnowledgeBasesReadable', () => {
    function kb(id: string) {
      return {
        id,
        domain_id: 'dom-acme',
        name: 'Atlas',
        status: 'ready',
        active: true,
        chunking_strategy: 'flat',
        ocr_mode: 'digital',
        chunk_count: 0,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z'
      }
    }

    it('accepts a base the organization owns even though it has no local row', async () => {
      const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === 'https://atlas.acme.test/api/v1/knowledge-bases/kb-owned') {
          return new Response(JSON.stringify(kb('kb-owned')), { status: 200 })
        }
        return new Response('Not found', { status: 404 })
      })

      await expect(
        new AtlasKnowledgeService({ fetchFn }).assertKnowledgeBasesReadable(['kb-owned'])
      ).resolves.toBeUndefined()
    })

    it('names the organization when Atlas hides a base owned by another domain', async () => {
      const fetchFn = vi.fn(async () => new Response('Not found', { status: 404 }))
      const service = new AtlasKnowledgeService({ fetchFn })

      // Atlas answers 404 for both "no such base" and "another domain's base".
      await expect(service.assertKnowledgeBasesReadable(['kb-foreign'])).rejects.toThrow(
        /'kb-foreign' is not available in the organization Acme/
      )
    })

    it('does not block a save when Atlas is unreachable', async () => {
      const fetchFn = vi.fn(async () => new Response('Bad gateway', { status: 502 }))
      const service = new AtlasKnowledgeService({ fetchFn })

      await expect(service.assertKnowledgeBasesReadable(['kb-owned'])).resolves.toBeUndefined()
    })
  })
})
