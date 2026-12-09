import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { mockMainLoggerService } from '@test-mocks/MainLoggerService'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  shell: { openExternal: vi.fn() },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (v: string) => Buffer.from(v, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8')
  }
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { application } from '@application'
import { BaseService } from '@main/core/lifecycle'
import type { LoopbackCallbackTransport } from '@main/services/oauth/runtime/LoopbackCallbackTransport'

import { DialogistAuthService, DialogistAuthTransientError, normalizeIssuerUrl } from '../DialogistAuthService'
import { EnterpriseCredentialStore } from '../EnterpriseCredentialStore'

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${header}.${body}.sig`
}

describe('normalizeIssuerUrl', () => {
  it('normalizes trailing slashes and rejects non-http(s) URLs', () => {
    expect(normalizeIssuerUrl('https://sso.acme.internal///')).toBe('https://sso.acme.internal')
    expect(normalizeIssuerUrl('http://localhost:8080/auth/')).toBe('http://localhost:8080/auth')
    expect(() => normalizeIssuerUrl('')).toThrow()
    expect(() => normalizeIssuerUrl('ftp://sso.acme.internal')).toThrow()
  })
})

describe('DialogistAuthService', () => {
  let tmpDir: string
  let store: EnterpriseCredentialStore

  beforeEach(() => {
    BaseService.resetInstances()
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dialogist-auth-svc-'))
    store = new EnterpriseCredentialStore({
      getFilePath: () => path.join(tmpDir, 'dialogist-credentials.json')
    })
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('completes OIDC Authorization Code + PKCE S256 login over ephemeral loopback callback', async () => {
    const accessToken = makeJwt({ sub: 'user-1', org: { id: 'org-alpha', slug: 'alpha' } })
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === 'https://sso.acme.internal/oauth/token') {
        const body = new URLSearchParams(String(init?.body))
        expect(body.get('grant_type')).toBe('authorization_code')
        expect(body.get('client_id')).toBe('era-agent')
        expect(body.get('code')).toBe('auth-code-xyz')
        expect(body.get('redirect_uri')).toBe('http://127.0.0.1:43210/callback')

        const expectedChallenge = createHash('sha256')
          .update(body.get('code_verifier') ?? '')
          .digest()
          .toString('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '')
        expect(expectedChallenge).toBe(capturedChallenge)

        return new Response(
          JSON.stringify({
            access_token: accessToken,
            refresh_token: 'refresh-initial',
            token_type: 'Bearer',
            expires_in: 600
          }),
          { status: 200 }
        )
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    let capturedChallenge = ''
    let openedAuthorizeUrl = ''
    let stateGetter: (() => string) | null = null

    const fakeTransport = {
      tryAcquire: vi.fn(() => true),
      ready: Promise.resolve(),
      getBoundPort: vi.fn(() => 43210),
      close: vi.fn(),
      waitForAuthorizationCode: vi.fn(
        (expectedState: string | (() => string)) =>
          new Promise<string>((resolve) => {
            stateGetter = typeof expectedState === 'function' ? expectedState : () => expectedState
            setTimeout(() => resolve('auth-code-xyz'), 0)
          })
      )
    } as unknown as LoopbackCallbackTransport

    const openExternal = vi.fn(async (url: string) => {
      openedAuthorizeUrl = url
      const parsed = new URL(url)
      capturedChallenge = parsed.searchParams.get('code_challenge') ?? ''
      expect(parsed.origin + parsed.pathname).toBe('https://sso.acme.internal/oauth/authorize')
      expect(parsed.searchParams.get('response_type')).toBe('code')
      expect(parsed.searchParams.get('client_id')).toBe('era-agent')
      expect(parsed.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:43210/callback')
      expect(parsed.searchParams.get('scope')).toBe('openid profile email offline_access')
      expect(parsed.searchParams.get('code_challenge_method')).toBe('S256')
      expect(parsed.searchParams.get('nonce')).toBeTruthy()
      expect(parsed.searchParams.get('state')).toBe(stateGetter?.())
    })

    const service = new DialogistAuthService({
      credentialStore: store,
      fetchFn,
      openExternal,
      createTransport: () => fakeTransport
    })
    const settledHook = vi.fn(async () => undefined)
    service.setLoginSettledHook(settledHook)
    await service._doInit()
    await service.setIssuer('https://sso.acme.internal/')

    const result = await service.login()

    expect(openedAuthorizeUrl).toContain('sso.acme.internal/oauth/authorize')
    expect(result.outcome).toBe('signed-in')
    expect(result.state.phase).toBe('signed-in')
    expect(result.state.issuerUrl).toBe('https://sso.acme.internal')
    expect(result.state.activeOrgId).toBe('org-alpha')
    expect(store.get()).toMatchObject({
      accessToken,
      refreshToken: 'refresh-initial',
      issuerUrl: 'https://sso.acme.internal',
      activeOrgId: 'org-alpha'
    })
    expect(settledHook).toHaveBeenCalledTimes(1)
    expect(vi.mocked(application.get('IpcApiService').broadcast)).toHaveBeenCalledWith(
      'dialogist.auth.state_changed',
      expect.objectContaining({ phase: 'signed-in' })
    )
  })

  it('returns cached token outside 60s margin and deduplicates concurrent refreshes', async () => {
    const now = 1_700_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    store.save({
      accessToken: 'still-valid',
      refreshToken: 'refresh-1',
      expiresAt: now + 120_000,
      issuerUrl: 'https://id.dialogist.cc',
      activeOrgId: 'org-1'
    })

    const fetchFn = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          access_token: 'refreshed-jwt',
          refresh_token: 'refresh-2',
          expires_in: 600
        }),
        { status: 200 }
      )
    })

    const service = new DialogistAuthService({ credentialStore: store, fetchFn })
    await service._doInit()

    // Within freshness window: no network call.
    expect(await service.getAccessToken()).toBe('still-valid')
    expect(fetchFn).not.toHaveBeenCalled()

    // Expiring within 60s margin: 3 concurrent calls must share ONE refresh request.
    store.save({
      accessToken: 'expiring-soon',
      refreshToken: 'refresh-1',
      expiresAt: now + 30_000,
      issuerUrl: 'https://id.dialogist.cc',
      activeOrgId: 'org-1'
    })
    await service.setIssuer('https://id.dialogist.cc')
    BaseService.resetInstances()
    const refreshedService = new DialogistAuthService({ credentialStore: store, fetchFn })
    await refreshedService._doInit()

    const [t1, t2, t3] = await Promise.all([
      refreshedService.getAccessToken(),
      refreshedService.getAccessToken(),
      refreshedService.getAccessToken()
    ])
    expect([t1, t2, t3]).toEqual(['refreshed-jwt', 'refreshed-jwt', 'refreshed-jwt'])
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(store.get()?.refreshToken).toBe('refresh-2')
  })

  it('preserves session on transient 5xx refresh errors and clears session on terminal 400 refresh failure', async () => {
    const now = 1_700_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    store.save({
      accessToken: 'expiring',
      refreshToken: 'refresh-1',
      expiresAt: now + 10_000,
      issuerUrl: 'https://id.dialogist.cc',
      activeOrgId: 'org-1'
    })

    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('Upstream unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response('invalid_grant', { status: 400 }))

    const service = new DialogistAuthService({ credentialStore: store, fetchFn })
    await service._doInit()

    await expect(service.getAccessToken()).rejects.toThrow(DialogistAuthTransientError)
    expect(service.getState().phase).toBe('signed-in')
    expect(store.get()).not.toBeNull()
    // A refresh that failed for now is told apart from one the server rejected.
    expect(service.getRefreshFailure()).toContain('503')
    expect(service.getState().sessionExpiredError).toBeUndefined()

    await expect(service.getAccessToken()).resolves.toBeNull()
    expect(service.getState().phase).toBe('signed-out')
    expect(store.get()).toBeNull()
    expect(service.getState().sessionExpiredError).toContain('invalid_grant')
    await expect(service.logout()).resolves.not.toHaveProperty('sessionExpiredError')
  })

  describe('when the server rejects the refresh token', () => {
    const refreshRejectedWith = async (body: string) => {
      const refreshToken = 'refresh-secret-0123456789'
      store.save({
        accessToken: 'expired',
        refreshToken,
        expiresAt: Date.now() - 1000,
        issuerUrl: 'https://id.example.test',
        activeOrgId: 'org-1'
      })
      const fetchFn = vi.fn().mockResolvedValue(new Response(body, { status: 400 }))
      const service = new DialogistAuthService({ credentialStore: store, fetchFn })
      await service._doInit()
      await expect(service.getAccessToken()).resolves.toBeNull()
      const [, , reason] = mockMainLoggerService.warn.mock.calls.find(([message]) =>
        String(message).includes('refresh token rejected')
      )!
      return { reason, refreshToken }
    }

    it('logs the OAuth error and its description, but nothing else of the answer', async () => {
      const { reason, refreshToken } = await refreshRejectedWith(
        JSON.stringify({
          error: 'invalid_grant',
          error_description: 'The refresh token refresh-secret-0123456789 was revoked',
          access_token: 'must-not-be-logged'
        })
      )

      expect(reason).toEqual({
        oauthError: 'invalid_grant',
        oauthErrorDescription: 'The refresh token <redacted> was revoked'
      })
      expect(JSON.stringify(reason)).not.toContain(refreshToken)
      expect(JSON.stringify(reason)).not.toContain('must-not-be-logged')
    })

    it.each(['invalid_grant', '<html>Bad request</html>', JSON.stringify({ message: 'no oauth fields' })])(
      'logs no OAuth fields from an answer that is not an OAuth error: %s',
      async (body) => {
        const { reason } = await refreshRejectedWith(body)

        expect(reason).toEqual({})
      }
    )
  })

  it('caches product tokens strictly in RAM with 45s margin and clears on switchOrg and logout', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T00:00:00Z'))

    store.save({
      accessToken: 'oidc-jwt',
      refreshToken: 'refresh-1',
      expiresAt: Date.now() + 3_600_000,
      issuerUrl: 'https://id.dialogist.cc',
      activeOrgId: 'org-1'
    })

    let issueCount = 0
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === 'https://id.dialogist.cc/api/v1/agent/token') {
        issueCount += 1
        return new Response(
          JSON.stringify({
            access_token: `atlas-jwt-${issueCount}`,
            expires_in: 300,
            audience: 'atlas'
          }),
          { status: 200 }
        )
      }
      if (url === 'https://id.dialogist.cc/oauth/revoke') {
        const body = new URLSearchParams(String(init?.body))
        expect(body.get('token')).toBe('refresh-1')
        expect(body.get('client_id')).toBe('era-agent')
        return new Response('', { status: 200 })
      }
      throw new Error(`Unexpected URL ${url}`)
    })

    const service = new DialogistAuthService({ credentialStore: store, fetchFn })
    await service._doInit()

    // Concurrent calls reuse inflight token request and RAM cache.
    const [p1, p2] = await Promise.all([service.getProductToken('atlas'), service.getProductToken('atlas')])
    expect(p1).toBe('atlas-jwt-1')
    expect(p2).toBe('atlas-jwt-1')
    expect(issueCount).toBe(1)

    // Within 255s (< 300s - 45s): still cached.
    vi.advanceTimersByTime(200_000)
    expect(await service.getProductToken('atlas')).toBe('atlas-jwt-1')
    expect(issueCount).toBe(1)

    // Advance past 45s safety margin (>= 255s elapsed): refreshes automatically.
    vi.advanceTimersByTime(60_000)
    expect(await service.getProductToken('atlas')).toBe('atlas-jwt-2')
    expect(issueCount).toBe(2)

    // switchOrg clears product token RAM cache and fires session switch.
    await service.switchOrg('org-2')
    expect(service.getActiveOrgId()).toBe('org-2')
    expect(await service.getProductToken('atlas')).toBe('atlas-jwt-3')
    expect(issueCount).toBe(3)

    // Verify product tokens were never written to disk store.
    expect(JSON.stringify(store.readState())).not.toContain('atlas-jwt')

    // logout revokes refresh token and clears store & caches (keeping issuerUrl).
    const stateAfterLogout = await service.logout()
    expect(stateAfterLogout.phase).toBe('signed-out')
    expect(stateAfterLogout.issuerUrl).toBe('https://id.dialogist.cc')
    expect(store.get()).toBeNull()
    await expect(service.getProductToken('atlas')).rejects.toThrow()
  })
})
