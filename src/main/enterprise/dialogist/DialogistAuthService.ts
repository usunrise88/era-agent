import { createHash, randomBytes } from 'node:crypto'

import { net, shell } from 'electron'
import * as z from 'zod'

import { application } from '@application'
import { loggerService } from '@logger'
import {
  BaseService,
  Conditional,
  Emitter,
  type Event,
  Injectable,
  Phase,
  ServicePhase,
  when
} from '@main/core/lifecycle'
import { LoopbackCallbackTransport } from '@main/services/oauth/runtime/LoopbackCallbackTransport'
import {
  DIALOGIST_CLIENT_ID,
  DIALOGIST_DEFAULT_ISSUER_URL,
  DIALOGIST_OAUTH_SCOPES
} from '@shared/data/presets/dialogist'
import type { DialogistAuthState, DialogistLoginResult, DialogistProvisioning } from '@shared/ipc/schemas/dialogist'
import { getActiveBrand } from '@shared/utils/brand'
import { redactLiteral, redactSecretText } from '@shared/utils/redaction'

import type { DialogistAuthHeaderContext } from './dialogistFetch'
import { type DialogistStoredCredentials, EnterpriseCredentialStore } from './EnterpriseCredentialStore'

const logger = loggerService.withContext('DialogistAuthService')

const TOKEN_REFRESH_MARGIN_MS = 60_000
const PRODUCT_TOKEN_REFRESH_MARGIN_MS = 45_000
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000
const HTTP_TIMEOUT_MS = 30_000
const TRANSIENT_4XX = new Set([408, 425, 429])

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  id_token: z.string().optional(),
  token_type: z.string().optional(),
  expires_in: z.number().positive().optional()
})

const oauthErrorSchema = z.object({ error: z.string(), error_description: z.string().optional() })

/** The server's own reason for a rejected token request; the rest of its answer stays out of the log. */
function oauthRejection(
  error: DialogistOAuthHttpError,
  refreshToken: string
): { oauthError?: string; oauthErrorDescription?: string } {
  const clean = (text: string) => redactLiteral(redactSecretText(text), refreshToken).slice(0, 200)
  try {
    const parsed = oauthErrorSchema.safeParse(JSON.parse(error.body))
    if (!parsed.success) return {}
    const { error: code, error_description: description } = parsed.data
    return { oauthError: clean(code), ...(description && { oauthErrorDescription: clean(description) }) }
  } catch {
    return {}
  }
}

const productTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number().positive().optional(),
  audience: z.string().optional()
})

export class DialogistOAuthHttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: string
  ) {
    super(message)
    this.name = 'DialogistOAuthHttpError'
  }
}

export class DialogistAuthTransientError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'DialogistAuthTransientError'
  }
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export interface DialogistAuthServiceDeps {
  credentialStore?: EnterpriseCredentialStore
  fetchFn?: FetchLike
  openExternal?: (url: string) => Promise<void>
  createTransport?: () => LoopbackCallbackTransport
}

function base64UrlEncode(buffer: Buffer): string {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function normalizeIssuerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    throw new Error('Dialogist ID issuer URL cannot be empty')
  }
  const parsed = new URL(trimmed)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Dialogist ID issuer URL must use http or https')
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '')
}

function extractOrgFromJwt(token: string): string | null {
  try {
    const segments = token.split('.')
    if (segments.length < 2) return null
    const payload = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8')) as {
      org?: { id?: unknown; slug?: unknown } | null
    }
    if (payload.org && typeof payload.org === 'object') {
      if (typeof payload.org.id === 'string' && payload.org.id) return payload.org.id
      if (typeof payload.org.slug === 'string' && payload.org.slug) return payload.org.slug
    }
    return null
  } catch {
    return null
  }
}

function isTerminalRefreshFailure(error: unknown): boolean {
  return (
    error instanceof DialogistOAuthHttpError &&
    error.status >= 400 &&
    error.status < 500 &&
    !TRANSIENT_4XX.has(error.status)
  )
}

function defaultLoopbackTransport(): LoopbackCallbackTransport {
  return new LoopbackCallbackTransport({
    hosts: ['127.0.0.1'],
    port: 0,
    path: '/callback',
    redirectUri: 'http://127.0.0.1/callback'
  })
}

@Injectable('DialogistAuthService')
@ServicePhase(Phase.WhenReady)
@Conditional(when(() => getActiveBrand().features.dialogistAuth, 'Dialogist auth feature'))
export class DialogistAuthService extends BaseService {
  private readonly credentialStore: EnterpriseCredentialStore
  private readonly fetchFn: FetchLike
  private readonly openExternal: (url: string) => Promise<void>
  private readonly createTransport: () => LoopbackCallbackTransport

  private readonly _onStateChanged = new Emitter<DialogistAuthState>()
  public readonly onStateChanged: Event<DialogistAuthState> = this._onStateChanged.event

  private readonly _onSessionChanged = new Emitter<{ signedIn: boolean; orgSwitched?: boolean }>()
  public readonly onSessionChanged: Event<{ signedIn: boolean; orgSwitched?: boolean }> = this._onSessionChanged.event

  private credentials: DialogistStoredCredentials | null = null
  private issuerUrl: string = DIALOGIST_DEFAULT_ISSUER_URL
  private phase: DialogistAuthState['phase'] = 'signed-out'
  private provisioningStatus: DialogistAuthState['provisioningStatus'] = 'idle'
  private provisioningError: string | null = null
  private lastSyncedAt: number | null = null
  private provisioning: DialogistProvisioning | null = null

  private sessionGeneration = 0
  private sessionExpiredError: string | null = null
  private refreshFailure: string | null = null
  private refreshPromise: Promise<string | null> | null = null
  private activeLogin: { controller: AbortController; promise: Promise<DialogistLoginResult> } | null = null
  private activeTransport: LoopbackCallbackTransport | null = null
  private readonly productTokenCache = new Map<string, { token: string; expiresAt: number }>()
  private readonly productTokenInflight = new Map<string, Promise<string>>()
  private loginSettledHook?: () => Promise<void>

  constructor(deps: DialogistAuthServiceDeps = {}) {
    super()
    this.credentialStore = deps.credentialStore ?? new EnterpriseCredentialStore()
    this.fetchFn = deps.fetchFn ?? ((input, init) => net.fetch(input as string | Request, init))
    this.openExternal = deps.openExternal ?? ((url) => shell.openExternal(url))
    this.createTransport = deps.createTransport ?? defaultLoopbackTransport
  }

  protected onInit(): void {
    const persisted = this.credentialStore.readState()
    this.issuerUrl = persisted.issuerUrl
    this.credentials = persisted.credentials
    this.phase = persisted.credentials ? 'signed-in' : 'signed-out'
    this.provisioningStatus = 'idle'
    this.provisioningError = null
    this.provisioning = null
    this.lastSyncedAt = null
  }

  protected onStop(): void {
    this.activeLogin?.controller.abort()
    this.activeLogin = null
    this.activeTransport?.close()
    this.activeTransport = null
    this.refreshPromise = null
    this.productTokenCache.clear()
    this.productTokenInflight.clear()
  }

  protected onDestroy(): void {
    this._onStateChanged.dispose()
    this._onSessionChanged.dispose()
  }

  public setLoginSettledHook(hook: () => Promise<void>): void {
    this.loginSettledHook = hook
  }

  public getIssuerUrl(): string {
    return this.issuerUrl
  }

  public getActiveOrgId(): string | null {
    return this.credentials?.activeOrgId ?? null
  }

  public getState(): DialogistAuthState {
    return {
      phase: this.phase,
      issuerUrl: this.issuerUrl,
      activeOrgId: this.credentials?.activeOrgId ?? null,
      expiresAt: this.credentials?.expiresAt ?? null,
      provisioningStatus: this.provisioningStatus,
      provisioningError: this.provisioningError,
      lastSyncedAt: this.lastSyncedAt,
      provisioning: this.provisioning,
      ...(this.sessionExpiredError !== null && { sessionExpiredError: this.sessionExpiredError })
    }
  }

  /** Why the access token could not be refreshed last time; null once a refresh or sign-in succeeded. */
  public getRefreshFailure(): string | null {
    return this.refreshFailure
  }

  public updateProvisioningSnapshot(snapshot: {
    status: DialogistAuthState['provisioningStatus']
    error?: string | null
    provisioning?: DialogistProvisioning | null
    lastSyncedAt?: number | null
    resolvedActiveOrgId?: string | null
  }): void {
    this.provisioningStatus = snapshot.status
    this.provisioningError = snapshot.error ?? null
    if (snapshot.provisioning !== undefined) {
      this.provisioning = snapshot.provisioning
    }
    if (snapshot.lastSyncedAt !== undefined) {
      this.lastSyncedAt = snapshot.lastSyncedAt
    }
    if (
      snapshot.resolvedActiveOrgId &&
      this.credentials &&
      this.credentials.activeOrgId !== snapshot.resolvedActiveOrgId
    ) {
      this.credentials = { ...this.credentials, activeOrgId: snapshot.resolvedActiveOrgId }
      this.credentialStore.save(this.credentials)
    }
    this.broadcastState()
  }

  public async setIssuer(rawIssuerUrl: string): Promise<DialogistAuthState> {
    const normalized = normalizeIssuerUrl(rawIssuerUrl)
    if (normalized === this.issuerUrl) {
      return this.getState()
    }

    const hadSession = Boolean(this.credentials)
    this.sessionExpiredError = null
    this.issuerUrl = normalized
    this.credentialStore.setIssuerUrl(normalized)

    if (hadSession) {
      this.clearLocalSessionState()
      this._onSessionChanged.fire({ signedIn: false })
    }
    this.broadcastState()
    return this.getState()
  }

  public async login(options?: { issuerUrl?: string; orgHint?: string }): Promise<DialogistLoginResult> {
    if (this.activeLogin) {
      return this.activeLogin.promise
    }

    if (options?.issuerUrl) {
      await this.setIssuer(options.issuerUrl)
    }

    const controller = new AbortController()
    const promise = this.executeLogin(controller, options?.orgHint).finally(() => {
      if (this.activeLogin?.promise === promise) {
        this.activeLogin = null
      }
      this.activeTransport?.close()
      this.activeTransport = null
    })

    this.activeLogin = { controller, promise }
    return promise
  }

  public async cancelLogin(): Promise<DialogistAuthState> {
    if (this.activeLogin) {
      this.activeLogin.controller.abort()
      await this.activeLogin.promise.catch(() => undefined)
    }
    if (!this.credentials) {
      this.phase = 'signed-out'
      this.broadcastState()
    }
    return this.getState()
  }

  private async executeLogin(controller: AbortController, orgHint?: string): Promise<DialogistLoginResult> {
    const transport = this.createTransport()
    if (!transport.tryAcquire()) {
      throw new Error('A Dialogist ID sign-in flow is already in progress')
    }
    this.activeTransport = transport
    this.phase = 'authorizing'
    this.broadcastState()

    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(LOGIN_TIMEOUT_MS)])
    const codeVerifier = base64UrlEncode(randomBytes(32))
    const codeChallenge = base64UrlEncode(createHash('sha256').update(codeVerifier).digest())
    const state = randomBytes(16).toString('hex')
    const nonce = randomBytes(16).toString('hex')

    try {
      const codePromise = transport.waitForAuthorizationCode(() => state, signal)
      void codePromise.catch(() => undefined)
      await transport.ready
      if (signal.aborted) {
        throw new DOMException('Dialogist ID sign-in cancelled', 'AbortError')
      }

      const port = transport.getBoundPort()
      if (!port) {
        throw new Error('Failed to bind local loopback callback port')
      }

      const redirectUri = `http://127.0.0.1:${port}/callback`
      const authorizeUrl = new URL(`${this.issuerUrl}/oauth/authorize`)
      authorizeUrl.searchParams.set('response_type', 'code')
      authorizeUrl.searchParams.set('client_id', DIALOGIST_CLIENT_ID)
      authorizeUrl.searchParams.set('redirect_uri', redirectUri)
      authorizeUrl.searchParams.set('scope', DIALOGIST_OAUTH_SCOPES)
      authorizeUrl.searchParams.set('code_challenge', codeChallenge)
      authorizeUrl.searchParams.set('code_challenge_method', 'S256')
      authorizeUrl.searchParams.set('state', state)
      authorizeUrl.searchParams.set('nonce', nonce)
      if (orgHint?.trim()) {
        authorizeUrl.searchParams.set('org_hint', orgHint.trim())
      }

      await Promise.race([this.openExternal(authorizeUrl.toString()), codePromise.then(() => undefined)])
      const code = await codePromise

      const tokenPayload = await this.postFormToken({
        grant_type: 'authorization_code',
        client_id: DIALOGIST_CLIENT_ID,
        code,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier
      })

      if (!tokenPayload.refresh_token) {
        throw new Error('Dialogist ID token response did not include refresh_token')
      }

      const expiresInMs = (tokenPayload.expires_in ?? 600) * 1000
      const stored: DialogistStoredCredentials = {
        accessToken: tokenPayload.access_token,
        refreshToken: tokenPayload.refresh_token,
        expiresAt: Date.now() + expiresInMs,
        issuerUrl: this.issuerUrl,
        activeOrgId: orgHint?.trim() || extractOrgFromJwt(tokenPayload.access_token),
        ...(tokenPayload.id_token ? { idToken: tokenPayload.id_token } : {})
      }

      this.sessionGeneration += 1
      this.sessionExpiredError = null
      this.refreshFailure = null
      this.credentials = stored
      this.credentialStore.save(stored)
      this.productTokenCache.clear()
      this.productTokenInflight.clear()
      this.phase = 'signed-in'
      this.broadcastState()
      this._onSessionChanged.fire({ signedIn: true })

      if (this.loginSettledHook) {
        await this.loginSettledHook().catch((error) => {
          logger.warn('Post-login provisioning hook failed', error as Error)
        })
      }

      return { outcome: 'signed-in', state: this.getState() }
    } catch (error) {
      const wasCancelled = controller.signal.aborted
      this.phase = this.credentials ? 'signed-in' : 'signed-out'
      this.broadcastState()

      if (wasCancelled) {
        return { outcome: 'cancelled', state: this.getState() }
      }
      const message = error instanceof Error ? error.message : String(error)
      logger.error('Dialogist ID sign-in failed', error as Error)
      return { outcome: 'failed', state: this.getState(), error: message }
    }
  }

  public async getAccessToken(options?: { forceRefresh?: boolean }): Promise<string | null> {
    const creds = this.credentials
    if (!creds) {
      return null
    }

    if (!options?.forceRefresh && Date.now() < creds.expiresAt - TOKEN_REFRESH_MARGIN_MS) {
      return creds.accessToken
    }

    return this.refreshAccessToken()
  }

  public async getAuthHeaderContext(options?: { forceRefresh?: boolean }): Promise<DialogistAuthHeaderContext | null> {
    const accessToken = await this.getAccessToken(options)
    if (!accessToken || !this.credentials) {
      return null
    }
    return {
      accessToken,
      activeOrgId: this.credentials.activeOrgId
    }
  }

  private refreshAccessToken(): Promise<string | null> {
    if (this.refreshPromise) {
      return this.refreshPromise
    }

    const startGeneration = this.sessionGeneration
    const creds = this.credentials
    if (!creds) {
      return Promise.resolve(null)
    }

    let promise: Promise<string | null> | null = null
    promise = (async () => {
      try {
        const tokenPayload = await this.postFormToken({
          grant_type: 'refresh_token',
          client_id: DIALOGIST_CLIENT_ID,
          refresh_token: creds.refreshToken
        })

        if (this.sessionGeneration !== startGeneration || !this.credentials) {
          return null
        }

        const updated: DialogistStoredCredentials = {
          accessToken: tokenPayload.access_token,
          refreshToken: tokenPayload.refresh_token ?? creds.refreshToken,
          expiresAt: Date.now() + (tokenPayload.expires_in ?? 600) * 1000,
          issuerUrl: creds.issuerUrl,
          activeOrgId: creds.activeOrgId ?? extractOrgFromJwt(tokenPayload.access_token),
          ...(tokenPayload.id_token
            ? { idToken: tokenPayload.id_token }
            : creds.idToken
              ? { idToken: creds.idToken }
              : {})
        }

        this.refreshFailure = null
        this.credentials = updated
        this.credentialStore.save(updated)
        this.phase = 'signed-in'
        this.broadcastState()
        return updated.accessToken
      } catch (error) {
        if (this.sessionGeneration !== startGeneration) {
          return null
        }
        if (isTerminalRefreshFailure(error)) {
          logger.warn(
            'Dialogist refresh token rejected; clearing session',
            error as Error,
            oauthRejection(error as DialogistOAuthHttpError, creds.refreshToken)
          )
          this.clearLocalSessionState()
          const { message, body } = error as DialogistOAuthHttpError
          this.sessionExpiredError = body ? `${message}: ${body}` : message
          this._onSessionChanged.fire({ signedIn: false })
          this.broadcastState()
          return null
        }
        const transient = new DialogistAuthTransientError('Failed to refresh Dialogist access token', error)
        this.refreshFailure = `${transient.message}: ${error instanceof Error ? error.message : String(error)}`
        throw transient
      } finally {
        if (this.refreshPromise === promise) {
          this.refreshPromise = null
        }
      }
    })()

    this.refreshPromise = promise
    return promise
  }

  public async getProductToken(
    audience: 'atlas',
    orgId?: string,
    options?: { forceRefresh?: boolean }
  ): Promise<string> {
    const creds = this.credentials
    if (!creds) {
      throw new Error('Dialogist ID session is required to obtain a product token')
    }

    const effectiveOrg = orgId?.trim() || creds.activeOrgId || undefined
    const cacheKey = `${creds.issuerUrl}::${audience}::${effectiveOrg ?? ''}`
    if (options?.forceRefresh) {
      this.productTokenCache.delete(cacheKey)
    } else {
      const cached = this.productTokenCache.get(cacheKey)
      if (cached && Date.now() < cached.expiresAt - PRODUCT_TOKEN_REFRESH_MARGIN_MS) {
        return cached.token
      }
    }

    const inflight = this.productTokenInflight.get(cacheKey)
    if (inflight) {
      return inflight
    }

    const generation = this.sessionGeneration
    const promise = (async () => {
      const requestOnce = async (forceRefresh: boolean) => {
        const accessToken = await this.getAccessToken({ forceRefresh })
        if (!accessToken) {
          throw new Error('Dialogist ID session is unavailable')
        }
        return this.fetchFn(`${creds.issuerUrl}/api/v1/agent/token`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            audience,
            ...(effectiveOrg ? { org: effectiveOrg } : {})
          }),
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
        })
      }

      let response = await requestOnce(false)
      if (response.status === 401) {
        void response.body?.cancel?.().catch(() => undefined)
        response = await requestOnce(true)
      }

      if (!response.ok) {
        const body = await response.text().catch(() => '')
        throw new DialogistOAuthHttpError(
          `Failed to issue Dialogist product token for ${audience}: ${response.status}`,
          response.status,
          body
        )
      }

      const parsed = productTokenResponseSchema.parse(await response.json())
      if (this.sessionGeneration === generation) {
        const expiresAt = Date.now() + (parsed.expires_in ?? 300) * 1000
        this.productTokenCache.set(cacheKey, { token: parsed.access_token, expiresAt })
      }
      return parsed.access_token
    })().finally(() => {
      if (this.productTokenInflight.get(cacheKey) === promise) {
        this.productTokenInflight.delete(cacheKey)
      }
    })

    this.productTokenInflight.set(cacheKey, promise)
    return promise
  }

  public async switchOrg(orgId: string): Promise<DialogistAuthState> {
    if (!this.credentials) {
      throw new Error('Cannot switch organization while signed out')
    }
    const nextOrgId = orgId.trim()
    if (!nextOrgId) {
      throw new Error('Organization identifier is required')
    }

    this.credentials = { ...this.credentials, activeOrgId: nextOrgId }
    this.credentialStore.save(this.credentials)
    this.productTokenCache.clear()
    this.productTokenInflight.clear()
    this.broadcastState()
    this._onSessionChanged.fire({ signedIn: true, orgSwitched: true })
    return this.getState()
  }

  public async logout(): Promise<DialogistAuthState> {
    const creds = this.credentials
    if (creds?.refreshToken) {
      try {
        await this.fetchFn(`${creds.issuerUrl}/oauth/revoke`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            token: creds.refreshToken,
            client_id: DIALOGIST_CLIENT_ID
          }).toString(),
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
        })
      } catch (error) {
        logger.warn('Failed to revoke Dialogist refresh token; clearing local session anyway', error as Error)
      }
    }

    this.clearLocalSessionState()
    this._onSessionChanged.fire({ signedIn: false })
    this.broadcastState()
    return this.getState()
  }

  private clearLocalSessionState(): void {
    this.sessionGeneration += 1
    this.sessionExpiredError = null
    this.refreshFailure = null
    this.refreshPromise = null
    this.credentials = null
    this.phase = 'signed-out'
    this.provisioningStatus = 'idle'
    this.provisioningError = null
    this.provisioning = null
    this.lastSyncedAt = null
    this.productTokenCache.clear()
    this.productTokenInflight.clear()
    this.credentialStore.clearSession()
  }

  private broadcastState(): void {
    const state = this.getState()
    this._onStateChanged.fire(state)
    application.get('IpcApiService').broadcast('dialogist.auth.state_changed', state)
  }

  private async postFormToken(params: Record<string, string>) {
    const response = await this.fetchFn(`${this.issuerUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      throw new DialogistOAuthHttpError(`Dialogist token endpoint returned ${response.status}`, response.status, body)
    }

    return tokenResponseSchema.parse(await response.json())
  }
}
