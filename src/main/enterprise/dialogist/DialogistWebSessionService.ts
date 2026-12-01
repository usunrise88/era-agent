import { createHash, randomBytes } from 'node:crypto'

import { app, net, session, webContents } from 'electron'
import * as z from 'zod'

import { application } from '@application'
import { loggerService } from '@logger'
import { BaseService, Conditional, DependsOn, Injectable, Phase, ServicePhase, when } from '@main/core/lifecycle'
import { DIALOGIST_WEB_PARTITION, findDialogistProductByUrl } from '@shared/data/presets/dialogist'
import type { DialogistAuthState } from '@shared/ipc/schemas/dialogist'
import type { WindowId } from '@shared/ipc/types'
import { getActiveBrand } from '@shared/utils/brand'

import type { FetchLike } from './DialogistAuthService'

const logger = loggerService.withContext('DialogistWebSessionService')

const TICKET_TIMEOUT_MS = 10_000
const LOAD_TIMEOUT_MS = 30_000
const SESSION_COOKIE = 'dlg_sid'
const HANDOFF_HEADERS = 'Content-Type: application/x-www-form-urlencoded\nX-Dialogist-Handoff: 1'

const ticketResponseSchema = z.object({ ticket: z.string().min(1) })

export interface DialogistWebSessionServiceDeps {
  fetchFn?: FetchLike
}

/** Where this installation takes a web session ticket, and which sign-in the partition would then hold. */
interface HandoffTarget {
  ticketEndpoint: string
  endpoint: string
  org: string | null
  key: string
}

/**
 * Dialogist product webviews: their shared partition, where they may navigate, and the hand-over
 * of Era's sign-in to them. Tickets and verifiers stay in this process and travel in POST bodies only.
 */
@Injectable('DialogistWebSessionService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['DialogistAuthService'])
@Conditional(when(() => getActiveBrand().features.dialogistAuth, 'Dialogist auth feature'))
export class DialogistWebSessionService extends BaseService {
  private readonly fetchFn: FetchLike
  /** Kept after sign-out, so a tab that is already open can still show the product's own login. */
  private origins = new Set<string>()
  /** Open product guests and the product address each returns to when the session is replaced. */
  private readonly guests = new Map<Electron.WebContents, string>()
  private generation = 0
  private handedKey: string | null = null
  private refusedKey: string | null = null
  private lastFailure: { reason: string; at: number } | null = null
  private handoff: Promise<boolean> | null = null
  private clearing: Promise<void> = Promise.resolve()

  constructor(deps: DialogistWebSessionServiceDeps = {}) {
    super()
    this.fetchFn = deps.fetchFn ?? ((input, init) => net.fetch(input as string | Request, init))
  }

  protected onInit(): void {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) return
    this.registerDisposable(authService.onSessionChanged(() => this.replaceSession()))
    this.installPermissionPolicy()
    this.installGuestGate()
  }

  protected onStop(): void {
    this.guests.clear()
    this.handoff = null
  }

  /** Loads `url` in a product webview the caller owns, handing Era's sign-in over first when needed. */
  public async openInGuest(webviewId: number, url: string, senderId: WindowId | null): Promise<void> {
    const guest = webContents.fromId(webviewId)
    const host = senderId ? application.get('WindowManager').getWindow(senderId) : undefined
    if (
      !guest ||
      guest.isDestroyed() ||
      !host ||
      guest.hostWebContents !== host.webContents ||
      guest.session !== this.partition()
    ) {
      throw new Error('The caller does not own this webview')
    }
    if (!this.isAllowed(url)) {
      throw new Error('The address does not belong to a Dialogist product')
    }

    const products = application.getOptional('DialogistAuthService')?.getState().provisioning?.products ?? []
    if (!this.guests.has(guest)) {
      guest.once('destroyed', () => this.guests.delete(guest))
    }
    this.guests.set(guest, findDialogistProductByUrl(products, url)?.url ?? url)
    await this.load(guest, url)
  }

  /** Whether this installation takes Era's sign-in over to its products; meaningful while signed in. */
  public getSupport(): 'supported' | 'unsupported' | 'misaddressed' {
    const web = application.getOptional('DialogistAuthService')?.getState().provisioning?.web_session
    if (!web?.enabled || !web.endpoint || !web.ticket_endpoint) return 'unsupported'
    return this.handoffTarget() ? 'supported' : 'misaddressed'
  }

  /** The last hand-over the server did not take, until one succeeds or the session is replaced. */
  public getHandoffFailure(): { reason: string; at: number } | null {
    return this.lastFailure
  }

  /** The product then shows its own sign-in page, which says nothing about why. */
  private reportFailure(reason: string): void {
    this.lastFailure = { reason, at: Date.now() }
    application.get('IpcApiService').broadcast('dialogist.web_session.failed', { reason })
  }

  private partition(): Electron.Session {
    return session.fromPartition(DIALOGIST_WEB_PARTITION)
  }

  /** Product and ID addresses named by provisioning. */
  private isAllowed(url: string): boolean {
    const state = application.getOptional('DialogistAuthService')?.getState()
    if (state?.provisioning) {
      const { installation, products } = state.provisioning
      this.origins = new Set(
        [state.issuerUrl, installation.portal_url, ...products.map((product) => product.url)].flatMap((address) => {
          const parsed = URL.parse(address)
          return parsed && /^https?:$/.test(parsed.protocol) ? [parsed.origin] : []
        })
      )
    }
    const target = URL.parse(url)
    return !!target && /^https?:$/.test(target.protocol) && this.origins.has(target.origin)
  }

  private installPermissionPolicy(): void {
    const partition = this.partition()
    // `openExternal` stays denied: leaving the app goes through `openOutside` only.
    partition.setPermissionRequestHandler((_contents, permission, callback, details) =>
      callback(permission !== 'openExternal' && this.isAllowed(details.requestingUrl))
    )
    partition.setPermissionCheckHandler((_contents, _permission, origin) => this.isAllowed(origin))
    this.registerDisposable(() => {
      partition.setPermissionRequestHandler(null)
      partition.setPermissionCheckHandler(null)
    })
  }

  /** On every host, because a detached tab window attaches product webviews too. */
  private installGuestGate(): void {
    const gate = (host: Electron.WebContents) => {
      host.on('will-attach-webview', (event, webPreferences, params) => {
        if (params.partition !== DIALOGIST_WEB_PARTITION) return
        // A product guest starts blank and is navigated from here; it names no preferences of its own.
        if (
          params.src !== 'about:blank' ||
          params.preload ||
          params.webpreferences ||
          params.blinkfeatures ||
          params.disableblinkfeatures
        ) {
          event.preventDefault()
          return
        }
        webPreferences.preload = application.getPath('feature.webview.preload_file')
        webPreferences.nodeIntegration = false
        webPreferences.nodeIntegrationInSubFrames = false
        webPreferences.contextIsolation = true
        webPreferences.sandbox = true
        webPreferences.webSecurity = true
        webPreferences.allowRunningInsecureContent = false
        webPreferences.webviewTag = false
      })
      host.on('did-attach-webview', (_event, guest) => {
        if (guest.session === this.partition()) this.contain(guest)
      })
    }
    webContents.getAllWebContents().forEach(gate)
    const onCreated = (_event: Electron.Event, contents: Electron.WebContents) => gate(contents)
    app.on('web-contents-created', onCreated)
    this.registerDisposable(() => app.removeListener('web-contents-created', onCreated))
  }

  private contain(guest: Electron.WebContents): void {
    const stayInside = (event: Electron.Event<{ url: string; isMainFrame: boolean }>) => {
      if (!event.isMainFrame || this.isAllowed(event.url)) return
      event.preventDefault()
      this.openOutside(event.url)
    }
    guest.on('will-navigate', stayInside)
    guest.on('will-redirect', stayInside)
    guest.setWindowOpenHandler(({ url }) => {
      if (this.isAllowed(url)) void guest.loadURL(url).catch(() => undefined)
      else this.openOutside(url)
      return { action: 'deny' }
    })
  }

  private openOutside(url: string): void {
    void application
      .get('MainWindowService')
      .openWebsite(url, true)
      .catch((error) => logger.warn('Failed to open a link from a Dialogist product', error as Error))
  }

  private async load(guest: Electron.WebContents, url: string): Promise<void> {
    const generation = this.generation
    await this.clearing
    if (guest.isDestroyed()) return
    const isFirstLoad = ['', 'about:blank'].includes(guest.getURL())

    if (!(await this.handOver(guest, url))) {
      await this.stopLoading(guest)
      // The session was replaced meanwhile: its own reload takes the guest on.
      if (generation !== this.generation || guest.isDestroyed()) return
      // A failed load leaves Chromium's own error page in the guest.
      await this.settled(guest, guest.loadURL(url))
    }
    // Back must not lead to the blank start page or to a refused hand-over.
    if (isFirstLoad && !guest.isDestroyed()) guest.navigationHistory.clear()
  }

  /** `loadURL` settles on whichever load finishes first, so one still running must end before it. */
  private async stopLoading(guest: Electron.WebContents): Promise<void> {
    if (guest.isDestroyed() || !guest.isLoading()) return
    const stopped = new Promise<void>((resolve) => guest.once('did-stop-loading', () => resolve()))
    guest.stop()
    await this.settled(guest, stopped)
  }

  /**
   * Waits for a guest operation, whatever its outcome. A closed guest may never settle it, and a
   * hand-over that never ends would hold back every product opened after it.
   */
  private async settled(guest: Electron.WebContents, operation: Promise<unknown>): Promise<void> {
    let release = () => {}
    const abandoned = new Promise<void>((resolve) => (release = resolve))
    const timer = setTimeout(release, LOAD_TIMEOUT_MS)
    guest.once('destroyed', release)
    try {
      await Promise.race([operation, abandoned])
    } catch {
      // The caller reads the outcome off the guest.
    } finally {
      clearTimeout(timer)
      guest.removeListener('destroyed', release)
    }
  }

  /** `true` when the guest was taken to `url` by a hand-over; `false` leaves loading it to the caller. */
  private async handOver(guest: Electron.WebContents, url: string): Promise<boolean> {
    // One hand-over at a time: the cookie the first one sets serves every other guest.
    while (this.handoff) await this.handoff

    const target = this.handoffTarget()
    if (!target || target.key === this.refusedKey) return false
    if (target.key === this.handedKey) {
      const cookies = await this.partition().cookies.get({ url: target.endpoint, name: SESSION_COOKIE })
      if (cookies.length > 0) return false
      if (this.handoff) return this.handOver(guest, url)
    }

    const generation = this.generation
    const handoff = this.runHandoff(guest, url, target)
      .catch((error) => {
        logger.warn('Dialogist web session hand-over failed', error as Error)
        if (generation === this.generation) {
          this.reportFailure(error instanceof Error ? error.message : String(error))
        }
        return false
      })
      .finally(() => {
        this.handoff = null
      })
    this.handoff = handoff
    return handoff
  }

  private handoffTarget(): HandoffTarget | null {
    const state = application.getOptional('DialogistAuthService')?.getState()
    const web = state?.provisioning?.web_session
    if (state?.phase !== 'signed-in' || !web?.enabled || !web.endpoint || !web.ticket_endpoint) return null

    // The access token goes to the ID we signed in to and nowhere else.
    const issuerOrigin = new URL(state.issuerUrl).origin
    if ([web.endpoint, web.ticket_endpoint].some((address) => URL.parse(address)?.origin !== issuerOrigin)) {
      logger.warn('Dialogist web session endpoints are not on the issuer origin')
      return null
    }
    return {
      ticketEndpoint: web.ticket_endpoint,
      endpoint: web.endpoint,
      org: state.activeOrgId,
      key: `${this.generation}|${issuerOrigin}|${state.activeOrgId ?? ''}`
    }
  }

  /** One ticket per navigation; a refused one is replaced once, never presented again. */
  private async runHandoff(guest: Electron.WebContents, url: string, target: HandoffTarget): Promise<boolean> {
    const generation = this.generation
    let forceRefresh = false
    let refusal: string | null = null
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const verifier = randomBytes(32).toString('base64url')
      const ticket = await this.requestTicket(target, verifier, forceRefresh)
      if (!ticket || guest.isDestroyed()) return false

      refusal = await this.postTicket(guest, target.endpoint, {
        ticket,
        code_verifier: verifier,
        return_to: new URL(url).toString()
      })
      if (!refusal) {
        this.handedKey = target.key
        this.lastFailure = null
        return true
      }
      logger.warn('Dialogist web session was refused', { code: refusal })
      if (refusal === 'web_session_ended') forceRefresh = true
      else if (refusal !== 'web_session_ticket_invalid') {
        if (refusal === 'web_session_not_allowed') this.refusedKey = target.key
        break
      }
    }
    // A replaced session or a closed tab stops the load; neither is the server's refusal.
    if (refusal && generation === this.generation && !guest.isDestroyed()) this.reportFailure(refusal)
    return false
  }

  private async requestTicket(target: HandoffTarget, verifier: string, forceRefresh: boolean): Promise<string | null> {
    const authService = application.getOptional('DialogistAuthService')
    const send = async (refresh: boolean) => {
      const accessToken = await authService?.getAccessToken({ forceRefresh: refresh })
      if (!accessToken) return null
      return this.fetchFn(target.ticketEndpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code_challenge: createHash('sha256').update(verifier).digest('base64url'),
          code_challenge_method: 'S256',
          ...(target.org ? { org: target.org } : {})
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(TICKET_TIMEOUT_MS)
      })
    }

    let response = await send(forceRefresh)
    if (response?.status === 401) response = await send(true)
    if (!response) return null
    if (!response.ok) throw new Error(`Dialogist web session ticket was not issued: HTTP ${response.status}`)
    return ticketResponseSchema.parse(await response.json()).ticket
  }

  /**
   * Navigates the guest with the ticket in a POST body. Returns `null` when ID answered by sending
   * the guest on, otherwise why it did not.
   */
  private async postTicket(
    guest: Electron.WebContents,
    endpoint: string,
    fields: Record<string, string>
  ): Promise<string | null> {
    await this.stopLoading(guest)
    let redirect: string | undefined
    const onRedirect = (event: Electron.Event<{ url: string; isMainFrame: boolean }>) => {
      if (event.isMainFrame) redirect ??= event.url
    }
    guest.on('will-redirect', onRedirect)
    // A page that moves on while loading rejects too, so only the redirect says what ID answered.
    await this.settled(
      guest,
      guest.loadURL(endpoint, {
        extraHeaders: HANDOFF_HEADERS,
        postData: [{ type: 'rawData', bytes: Buffer.from(new URLSearchParams(fields).toString()) }]
      })
    )
    guest.removeListener('will-redirect', onRedirect)

    if (!redirect) return 'no_redirect'
    const next = new URL(redirect)
    if (next.origin !== new URL(endpoint).origin || next.pathname !== '/error') return null
    return next.searchParams.get('code') ?? 'unknown'
  }

  /** Sign-in, sign-out and an organization switch each start the products from an empty partition. */
  private replaceSession(): void {
    this.generation += 1
    this.handedKey = null
    this.refusedKey = null
    this.lastFailure = null
    const open = [...this.guests].filter(([guest]) => !guest.isDestroyed())
    for (const [guest] of open) guest.stop()

    const previous = this.clearing
    this.clearing = (async () => {
      await previous
      // A hand-over still in flight would otherwise leave its cookie behind.
      await this.handoff
      const partition = this.partition()
      await partition.clearStorageData()
      await partition.clearAuthCache()
      await partition.clearCache()
    })().catch((error) => logger.warn('Failed to clear the Dialogist web session', error as Error))

    const generation = this.generation
    void this.provisioned()
      .then(async () => {
        if (generation !== this.generation) return
        await Promise.all(open.map(([guest, home]) => this.load(guest, home)))
      })
      .catch((error) => logger.warn('Failed to reload a Dialogist product', error as Error))
  }

  /** A sign-in is announced before its provisioning arrives, and the hand-over needs that. */
  private async provisioned(): Promise<void> {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) return
    const isKnown = (state: DialogistAuthState) =>
      state.phase !== 'signed-in' || !!state.provisioning || state.provisioningStatus === 'error'
    if (isKnown(authService.getState())) return
    await new Promise<void>((resolve) => {
      const subscription = authService.onStateChanged((state) => {
        if (!isKnown(state)) return
        subscription.dispose()
        resolve()
      })
    })
  }
}
