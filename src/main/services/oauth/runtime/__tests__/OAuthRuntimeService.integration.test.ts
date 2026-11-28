import type { Server } from 'node:http'

import { setupTestDatabase } from '@test-helpers/db'
import { net, shell } from 'electron'
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'

import '@data/services/ProviderRegistryService'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { BaseService } from '@main/core/lifecycle'

import { OAuthSignInCancelledError } from '../../errors'
import { LoopbackCallbackTransport } from '../LoopbackCallbackTransport'
import type { OAuthRuntimeProviderContext } from '../types'

// The fixture provider carries `apiHost` in its own context (a provider-specific field);
// the runtime's public context type is the generic base, so tests narrow it explicitly.
const providerContext = (context: { apiHost?: string }) => context as OAuthRuntimeProviderContext
import { OAuthRuntimeService } from '../OAuthRuntimeService'
import type * as ProviderDefinitions from '../providerDefinitions'

const { API_KEY_OAUTH_ID } = vi.hoisted(() => ({ API_KEY_OAUTH_ID: 'api-key-oauth' }))

vi.mock('../providerDefinitions', async (importOriginal) => {
  const actual = await importOriginal<typeof ProviderDefinitions>()
  const { PkceOAuthClient } = await import('../PkceOAuthClient')
  const API_KEY_OAUTH_TIMEOUT_MS = 30_000
  type FixtureContext = { apiHost?: string }

  const resolveApiHost = (context?: FixtureContext): string => {
    const apiHost = context?.apiHost ?? 'https://oauth.example.ai'
    if (!['https://oauth.example.ai', 'https://oauth.example.dev'].includes(apiHost)) {
      throw new Error(`Unauthorized API host: ${apiHost}`)
    }
    return apiHost
  }
  // Fixture for the API-key-returning flavor of the runtime: it keeps an OAuth
  // session and hands back provisioned keys after persisting tokens, so the
  // loopback + token-store + post-persist paths stay covered.
  const apiKeyOAuthFixture = {
    providerId: API_KEY_OAUTH_ID,
    clientId: 'api-key-oauth-client',
    transport: {
      hosts: ['127.0.0.1'],
      port: 0,
      path: '/oauth/callback',
      redirectUri: 'http://127.0.0.1:0/oauth/callback'
    },
    matchesSignInContext: (current: FixtureContext, requested: FixtureContext) => current.apiHost === requested.apiHost,
    createClient: () => {
      const apiHost = resolveApiHost({ apiHost: 'https://oauth.example.ai' })
      return new PkceOAuthClient({
        clientId: 'api-key-oauth-client',
        authorizeUrl: `${apiHost}/oauth2/auth`,
        tokenUrl: `${apiHost}/oauth2/token`,
        redirectUri: 'http://127.0.0.1:0/oauth/callback',
        scope: 'openid profile email'
      })
    },
    afterPersistTokens: async (tokenData: { access_token: string }, context?: FixtureContext) => {
      const apiHost = resolveApiHost(context)
      const response = await net.fetch(`${apiHost}/api/v1/oauth/tokens`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(API_KEY_OAUTH_TIMEOUT_MS)
      })
      if (!response.ok) throw new Error(`Failed to fetch API keys: ${response.status}`)
      const keys = (await response.json()) as string[]
      return {
        apiKeys: keys
          .map((key) => key.trim())
          .filter(Boolean)
          .join(',')
      }
    }
  }

  return {
    ...actual,
    oauthProviderDefinitions: {
      ...actual.oauthProviderDefinitions,
      [API_KEY_OAUTH_ID]: apiKeyOAuthFixture
    }
  }
})

class TestOAuthRuntimeService extends OAuthRuntimeService {
  stopForTest() {
    return this.onStop()
  }
}

describe('OAuth login with a real callback server and token store', () => {
  const dbh = setupTestDatabase()
  let service: TestOAuthRuntimeService
  let callbackWait: MockInstance<LoopbackCallbackTransport['waitForAuthorizationCode']>
  const tokenData = { access_token: 'private-token', refresh_token: 'private-refresh', expires_in: 3600 }

  beforeEach(() => {
    BaseService.resetInstances()
    service = new TestOAuthRuntimeService()
    dbh.db
      .insert(userProviderTable)
      .values({ providerId: API_KEY_OAUTH_ID, name: 'API Key OAuth', orderKey: 'a0' })
      .run()
    vi.mocked(shell.openExternal).mockReset().mockResolvedValue()
    vi.mocked(net.fetch)
      .mockReset()
      .mockImplementation(async (input) => {
        const path = new URL(String(input)).pathname
        if (path === '/oauth2/token') return Response.json(tokenData)
        if (path === '/api/v1/oauth/tokens') return Response.json(['private-key'])
        throw new Error(`Unexpected OAuth request: ${path}`)
      })
    callbackWait = vi.spyOn(LoopbackCallbackTransport.prototype, 'waitForAuthorizationCode')
  })

  afterEach(async () => {
    await service.stopForTest()
    vi.restoreAllMocks()
  })

  async function authorize(browserCall = 0) {
    await vi.waitFor(() => expect(vi.mocked(shell.openExternal).mock.calls.length).toBeGreaterThan(browserCall))
    const authUrl = new URL(vi.mocked(shell.openExternal).mock.calls[browserCall][0])
    const transport = callbackWait.mock.contexts[browserCall] as { activeServers: Server[] }
    const address = transport.activeServers[0].address()
    if (!address || typeof address === 'string') throw new Error('Callback server is not listening')
    const callback = new URL(`http://127.0.0.1:${address.port}/oauth/callback`)
    callback.searchParams.set('state', authUrl.searchParams.get('state')!)
    callback.searchParams.set('code', 'test-code')
    const response = await fetch(callback)
    await response.text()
    expect(response.status).toBe(200)
  }

  it('delivers API keys only to the initiating window and account information to observers', async () => {
    const login = service.signIn('window-a', API_KEY_OAUTH_ID, 'owner')
    void login.catch(() => {})
    const repeated = service.signIn('window-a', API_KEY_OAUTH_ID, 'repeated')
    const observer = service.joinActiveSignIn('window-b', API_KEY_OAUTH_ID, 'observer')
    void observer.catch(() => {})
    await expect(service.signIn('window-b', API_KEY_OAUTH_ID, 'other')).rejects.toThrow(/another window/)

    await authorize()

    await expect(login).resolves.toEqual({ accountId: null, apiKeys: 'private-key' })
    await expect(repeated).resolves.toEqual({ accountId: null, apiKeys: 'private-key' })
    await expect(observer).resolves.toEqual({ status: 'completed', account: { accountId: null } })
    expect(dbh.db.select().from(userProviderTable).get()).toMatchObject({
      isEnabled: true,
      authConfig: { type: 'oauth', accessToken: 'private-token', refreshToken: 'private-refresh' }
    })
  })

  it('rejects a second login to a different server without interrupting the first', async () => {
    const login = service.signIn(
      'window-a',
      API_KEY_OAUTH_ID,
      'owner',
      providerContext({ apiHost: 'https://oauth.example.ai' })
    )
    void login.catch(() => {})
    await vi.waitFor(() => expect(shell.openExternal).toHaveBeenCalledOnce())

    await expect(
      service.signIn('window-a', API_KEY_OAUTH_ID, 'other', providerContext({ apiHost: 'https://oauth.example.dev' }))
    ).rejects.toThrow(/another server/)

    await authorize()
    await expect(login).resolves.toEqual({ accountId: null, apiKeys: 'private-key' })
  })

  it('rejects callers without a managed window before starting or observing a login', async () => {
    await expect(service.signIn(null, API_KEY_OAUTH_ID, 'unknown')).rejects.toThrow(/managed window/)
    await expect(service.joinActiveSignIn(null, API_KEY_OAUTH_ID, 'unknown')).rejects.toThrow(/managed window/)
    await expect(service.cancelSignIn(null, API_KEY_OAUTH_ID, 'unknown')).rejects.toThrow(/managed window/)
    expect(shell.openExternal).not.toHaveBeenCalled()
    expect(dbh.db.select().from(userProviderTable).get()?.authConfig).toBeNull()
  })

  it.each(['window-a', 'window-b'])(
    'allows a registered %s to cancel without trusting another window’s request id',
    async (windowId) => {
      let outcome: unknown = 'pending'
      const login = service.signIn('window-a', API_KEY_OAUTH_ID, 'owner').catch((error: unknown) => {
        outcome = error
        return error
      })
      await vi.waitFor(() => expect(shell.openExternal).toHaveBeenCalledOnce())
      await service.cancelSignIn('window-b', API_KEY_OAUTH_ID, 'owner')
      expect(outcome).toBe('pending')

      const remounted = service
        .joinActiveSignIn('window-a', API_KEY_OAUTH_ID, 'remounted')
        .catch((error: unknown) => error)
      const observer = service.joinActiveSignIn('window-b', API_KEY_OAUTH_ID, 'owner').catch((error: unknown) => error)
      await service.cancelSignIn(windowId, API_KEY_OAUTH_ID, windowId === 'window-a' ? 'remounted' : 'owner')
      for (const result of await Promise.all([login, remounted, observer])) {
        expect(result).toBeInstanceOf(OAuthSignInCancelledError)
      }

      const retry = service.signIn('window-a', API_KEY_OAUTH_ID, 'retry')
      void retry.catch(() => {})
      await service.cancelSignIn('window-a', API_KEY_OAUTH_ID, 'owner')
      await authorize(1)
      await expect(retry).resolves.toEqual({ accountId: null, apiKeys: 'private-key' })
    }
  )

  it('keeps a later callback server alive when a failed browser launch reaches its old timeout', async () => {
    const staleTimeout = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(staleTimeout.signal)
    const browserError = new Error('Browser launch failed')
    vi.mocked(shell.openExternal).mockRejectedValueOnce(browserError)
    await expect(service.signIn('window-a', API_KEY_OAUTH_ID, 'failed')).rejects.toHaveProperty('cause', browserError)

    const retry = service.signIn('window-a', API_KEY_OAUTH_ID, 'retry')
    void retry.catch(() => {})
    await vi.waitFor(() => expect(shell.openExternal).toHaveBeenCalledTimes(2))
    staleTimeout.abort()
    await authorize(1)
    await expect(retry).resolves.toEqual({ accountId: null, apiKeys: 'private-key' })
  })

  it('retains persisted tokens after an API-key timeout and allows another login', async () => {
    const timers = new Map<AbortSignal, AbortController>()
    let keyTimeout: AbortController | undefined
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const timer = new AbortController()
      timers.set(timer.signal, timer)
      return timer.signal
    })
    vi.mocked(net.fetch)
      .mockResolvedValueOnce(Response.json(tokenData))
      .mockImplementationOnce(
        (_url, options) =>
          new Promise<Response>((_resolve, reject) => {
            const signal = options?.signal
            if (signal) keyTimeout = timers.get(signal)
            signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
          })
      )
    const login = service.signIn('window-a', API_KEY_OAUTH_ID, 'timeout')
    void login.catch(() => {})
    await authorize()
    await vi.waitFor(() => expect(keyTimeout).toBeDefined())
    expect(dbh.db.select().from(userProviderTable).get()?.authConfig).toMatchObject({ accessToken: 'private-token' })
    const timeoutError = new DOMException('API-key request timed out', 'TimeoutError')
    keyTimeout!.abort(timeoutError)
    await expect(login).rejects.toHaveProperty('cause', timeoutError)
    expect(dbh.db.select().from(userProviderTable).get()?.authConfig).toMatchObject({
      accessToken: 'private-token',
      refreshToken: 'private-refresh'
    })

    const retry = service.signIn('window-a', API_KEY_OAUTH_ID, 'retry')
    void retry.catch(() => {})
    await authorize(1)
    await expect(retry).resolves.toEqual({ accountId: null, apiKeys: 'private-key' })
  })
})
