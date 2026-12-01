import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  const partition = {
    cookies: { get: vi.fn() },
    clearStorageData: vi.fn(),
    clearAuthCache: vi.fn(),
    clearCache: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setPermissionCheckHandler: vi.fn()
  }
  return { partition, guests: new Map<number, unknown>(), hosts: [] as unknown[] }
})

vi.mock('electron', () => ({
  app: { on: vi.fn(), removeListener: vi.fn() },
  net: { fetch: vi.fn() },
  session: { fromPartition: () => electron.partition },
  webContents: { getAllWebContents: () => electron.hosts, fromId: (id: number) => electron.guests.get(id) }
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { MockApplicationUtils } from '@test-mocks/main/application'

import { BaseService } from '@main/core/lifecycle'

import { DialogistWebSessionService } from '../DialogistWebSessionService'

const ID = 'https://id.example.test'
const FORGE = 'https://forge.example.test'
const ENDPOINT = `${ID}/api/v1/agent/web-session`
const TICKET_ENDPOINT = `${ENDPOINT}/ticket`
const SENDER = 'window-1'

type Redirect = string | null

class FakeGuest extends EventEmitter {
  url = 'about:blank'
  loads: Array<{ url: string; body?: URLSearchParams; headers?: string }> = []
  /** What ID answers to each posted ticket: a `Location`, or `null` for a non-redirect response. */
  answers: Redirect[] = []
  openHandler?: (details: { url: string }) => { action: string }
  navigationHistory = { clear: vi.fn() }
  session = electron.partition
  constructor(
    readonly id: number,
    readonly hostWebContents: unknown
  ) {
    super()
  }
  getType = () => 'webview'
  getURL = () => this.url
  isDestroyed = () => false
  isLoading = () => false
  stop = vi.fn()
  setWindowOpenHandler = (handler: FakeGuest['openHandler']) => {
    this.openHandler = handler
  }
  loadURL = async (url: string, options?: { extraHeaders?: string; postData?: Array<{ bytes: Buffer }> }) => {
    const body = options?.postData ? new URLSearchParams(options.postData[0].bytes.toString()) : undefined
    this.loads.push({ url, body, headers: options?.extraHeaders })
    if (!body) {
      this.url = url
      return
    }
    const answer = this.answers.length ? this.answers.shift() : body.get('return_to')
    if (answer) this.emit('will-redirect', { url: answer, isMainFrame: true, preventDefault: vi.fn() })
    this.url = answer ?? url
  }
}

const refused = (code: string) => `${ID}/error?code=${code}`

describe('DialogistWebSessionService', () => {
  let state: any
  let sessionListeners: Array<() => void>
  let stateListeners: Set<(next: any) => void>
  let getAccessToken: ReturnType<typeof vi.fn>
  let openWebsite: ReturnType<typeof vi.fn>
  const broadcast = vi.fn()
  let fetchFn: ReturnType<typeof vi.fn>
  let host: EventEmitter
  let hostContents: unknown
  let service: DialogistWebSessionService
  let nextId: number

  const attachGuest = (): FakeGuest => {
    const guest = new FakeGuest(++nextId, hostContents)
    electron.guests.set(guest.id, guest)
    host.emit('did-attach-webview', {}, guest)
    return guest
  }

  const open = (guest: FakeGuest, url = `${FORGE}/agents/7?tab=a b`) => service.openInGuest(guest.id, url, SENDER)

  const tickets = () => fetchFn.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)))

  beforeEach(async () => {
    BaseService.resetInstances()
    vi.clearAllMocks()
    electron.guests.clear()
    electron.partition.cookies.get.mockResolvedValue([{ name: 'dlg_sid' }])
    nextId = 0

    host = new EventEmitter()
    hostContents = host
    electron.hosts = [host]

    state = {
      phase: 'signed-in',
      issuerUrl: ID,
      activeOrgId: 'org-a',
      provisioning: {
        installation: { portal_url: `${ID}/` },
        web_session: { enabled: true, ticket_endpoint: TICKET_ENDPOINT, endpoint: ENDPOINT },
        products: [{ id: 'forge', name: { en: 'Forge' }, url: FORGE, roles: [], state: 'ready' }]
      }
    }
    sessionListeners = []
    stateListeners = new Set()
    getAccessToken = vi.fn(async () => 'access-token')
    openWebsite = vi.fn(async () => undefined)
    let issued = 0
    fetchFn = vi.fn(async () => new Response(JSON.stringify({ ticket: `ticket-${++issued}`, expires_in: 60 })))

    MockApplicationUtils.setService('DialogistAuthService', {
      getState: () => state,
      getAccessToken,
      onSessionChanged: (listener: () => void) => {
        sessionListeners.push(listener)
        return { dispose: vi.fn() }
      },
      onStateChanged: (listener: (next: unknown) => void) => {
        stateListeners.add(listener)
        return { dispose: () => stateListeners.delete(listener) }
      }
    })
    MockApplicationUtils.setService('WindowManager', {
      getWindow: (id: string) => (id === SENDER ? { webContents: hostContents } : undefined)
    })
    MockApplicationUtils.setService('MainWindowService', { openWebsite })
    MockApplicationUtils.setService('IpcApiService', { broadcast })

    service = new DialogistWebSessionService({ fetchFn: fetchFn as never })
    await service._doInit()
  })

  afterEach(() => {
    MockApplicationUtils.resetServices()
  })

  it('hands the sign-in over in a POST body, with the ticket in no address', async () => {
    const guest = attachGuest()
    await open(guest)

    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(TICKET_ENDPOINT)
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer access-token')
    expect(init.redirect).toBe('error')

    expect(guest.loads).toHaveLength(1)
    const [post] = guest.loads
    expect(post.url).toBe(ENDPOINT)
    expect(post.headers).toBe('Content-Type: application/x-www-form-urlencoded\nX-Dialogist-Handoff: 1')
    expect(post.body?.get('ticket')).toBe('ticket-1')
    expect(post.body?.get('return_to')).toBe(`${FORGE}/agents/7?tab=a%20b`)
    // PKCE: ID gets the challenge with the ticket order and the verifier only with the ticket itself.
    const challenge = createHash('sha256').update(post.body!.get('code_verifier')!).digest('base64url')
    expect(tickets()[0]).toEqual({ code_challenge: challenge, code_challenge_method: 'S256', org: 'org-a' })
    expect(guest.navigationHistory.clear).toHaveBeenCalled()
  })

  it('hands over once while the partition keeps the session, and again after it is gone', async () => {
    await open(attachGuest())
    const second = attachGuest()
    await open(second, `${FORGE}/second`)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(second.loads).toEqual([{ url: `${FORGE}/second`, body: undefined, headers: undefined }])

    electron.partition.cookies.get.mockResolvedValue([])
    await open(attachGuest())
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('runs one hand-over when two products open at once', async () => {
    const first = attachGuest()
    const second = attachGuest()
    await Promise.all([open(first, `${FORGE}/a`), open(second, `${FORGE}/b`)])

    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(second.loads.map((load) => load.url)).toEqual([`${FORGE}/b`])
  })

  it.each([
    ['the server does not know the hand-over', () => delete state.provisioning.web_session],
    [
      'the hand-over is switched off',
      () => (state.provisioning.web_session = { enabled: false, ticket_endpoint: null, endpoint: null })
    ],
    ['Era is signed out', () => (state.phase = 'signed-out')],
    [
      'an endpoint is off the issuer origin',
      () => (state.provisioning.web_session.ticket_endpoint = 'https://evil.example.test/ticket')
    ]
  ])('opens the product plainly, without spending a token, when %s', async (_case, arrange) => {
    arrange()
    const guest = attachGuest()
    await open(guest, `${FORGE}/`)

    expect(fetchFn).not.toHaveBeenCalled()
    expect(guest.loads.map((load) => load.url)).toEqual([`${FORGE}/`])
  })

  it('opens the product plainly when no ticket is issued', async () => {
    fetchFn.mockResolvedValue(new Response('', { status: 405 }))
    const guest = attachGuest()
    await open(guest, `${FORGE}/`)

    expect(guest.loads.map((load) => load.url)).toEqual([`${FORGE}/`])
  })

  it('replaces a refused ticket once, then leaves the person on the product', async () => {
    const guest = attachGuest()
    guest.answers = [refused('web_session_ticket_invalid'), refused('web_session_ticket_invalid')]
    await open(guest, `${FORGE}/`)

    expect(guest.loads.map((load) => [load.url, load.body?.get('ticket')])).toEqual([
      [ENDPOINT, 'ticket-1'],
      [ENDPOINT, 'ticket-2'],
      [`${FORGE}/`, undefined]
    ])
  })

  it('does not retry a hand-over ID answered without a redirect', async () => {
    const guest = attachGuest()
    guest.answers = [null]
    await open(guest, `${FORGE}/`)

    expect(guest.loads.map((load) => load.url)).toEqual([ENDPOINT, `${FORGE}/`])
  })

  it('refreshes the access token when the sign-in behind the ticket ended', async () => {
    const guest = attachGuest()
    guest.answers = [refused('web_session_ended')]
    await open(guest)

    expect(getAccessToken.mock.calls.map(([options]) => options)).toEqual([
      { forceRefresh: false },
      { forceRefresh: true }
    ])
    expect(guest.loads).toHaveLength(2)
  })

  it('stops asking once ID says this client may not have a web session', async () => {
    const guest = attachGuest()
    guest.answers = [refused('web_session_not_allowed')]
    await open(guest, `${FORGE}/`)
    await open(attachGuest(), `${FORGE}/`)

    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('says why a product was left signed out, until a hand-over succeeds', async () => {
    const guest = attachGuest()
    guest.answers = [refused('web_session_ticket_invalid'), refused('web_session_ticket_invalid')]
    await open(guest)

    expect(broadcast).toHaveBeenCalledExactlyOnceWith('dialogist.web_session.failed', {
      reason: 'web_session_ticket_invalid'
    })
    expect(service.getHandoffFailure()?.reason).toBe('web_session_ticket_invalid')

    electron.partition.cookies.get.mockResolvedValue([])
    await open(attachGuest())
    expect(service.getHandoffFailure()).toBeNull()
  })

  it('reports a ticket the server will not issue, with its status', async () => {
    fetchFn.mockResolvedValue(new Response('', { status: 503 }))
    await open(attachGuest())

    expect(service.getHandoffFailure()?.reason).toContain('HTTP 503')
  })

  it('does not call a server that hands nothing over a failure', async () => {
    delete state.provisioning.web_session
    await open(attachGuest())

    expect(service.getSupport()).toBe('unsupported')
    expect(broadcast).not.toHaveBeenCalled()
  })

  it('loads only product and ID addresses, and only into a guest of the caller', async () => {
    const guest = attachGuest()
    await expect(open(guest, 'https://evil.example.test/')).rejects.toThrow('Dialogist product')
    await expect(open(guest, 'file:///etc/passwd')).rejects.toThrow('Dialogist product')
    await expect(service.openInGuest(guest.id, `${FORGE}/`, 'window-2')).rejects.toThrow('does not own')
    expect(guest.loads).toEqual([])
  })

  it('keeps the guest on product and ID addresses and sends the rest to the system browser', async () => {
    const guest = attachGuest()
    const navigate = (event: string, url: string, isMainFrame = true) => {
      const preventDefault = vi.fn()
      guest.emit(event, { url, isMainFrame, preventDefault })
      return preventDefault
    }

    expect(navigate('will-navigate', `${ID}/oauth/authorize`)).not.toHaveBeenCalled()
    expect(navigate('will-redirect', `${FORGE}/callback`)).not.toHaveBeenCalled()
    expect(navigate('will-redirect', 'https://cdn.example.test/frame', false)).not.toHaveBeenCalled()
    expect(openWebsite).not.toHaveBeenCalled()

    expect(navigate('will-navigate', 'https://forge.example.test.evil.test/')).toHaveBeenCalled()
    expect(navigate('will-redirect', 'https://other.example.test/')).toHaveBeenCalled()
    expect(guest.openHandler!({ url: 'https://popup.example.test/' })).toEqual({ action: 'deny' })
    expect(openWebsite.mock.calls).toEqual([
      ['https://forge.example.test.evil.test/', true],
      ['https://other.example.test/', true],
      ['https://popup.example.test/', true]
    ])

    expect(guest.openHandler!({ url: `${FORGE}/popup` })).toEqual({ action: 'deny' })
    expect(guest.loads.map((load) => load.url)).toContain(`${FORGE}/popup`)
  })

  it('attaches a product guest only blank, and without Node or its own preferences', () => {
    const attach = (params: Record<string, string>) => {
      const preventDefault = vi.fn()
      const webPreferences: Record<string, unknown> = { nodeIntegration: true, webviewTag: true, sandbox: false }
      host.emit('will-attach-webview', { preventDefault }, webPreferences, params)
      return { preventDefault, webPreferences }
    }
    const partition = 'persist:dialogist'

    const accepted = attach({ partition, src: 'about:blank' })
    expect(accepted.preventDefault).not.toHaveBeenCalled()
    expect(accepted.webPreferences).toMatchObject({
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false
    })

    expect(attach({ partition, src: 'https://evil.example.test/' }).preventDefault).toHaveBeenCalled()
    expect(attach({ partition, src: 'about:blank', preload: '/tmp/x.js' }).preventDefault).toHaveBeenCalled()
    expect(
      attach({ partition, src: 'about:blank', webpreferences: 'nodeIntegration=yes' }).preventDefault
    ).toHaveBeenCalled()
    expect(attach({ partition: 'persist:webview', src: 'https://x.test/' }).preventDefault).not.toHaveBeenCalled()
  })

  it('grants permissions to product pages only, and never external protocols', async () => {
    await open(attachGuest())
    const request = electron.partition.setPermissionRequestHandler.mock.calls[0][0]
    const ask = (permission: string, requestingUrl: string) =>
      new Promise((resolve) => request(null, permission, resolve, { requestingUrl }))

    await expect(ask('media', `${FORGE}/call`)).resolves.toBe(true)
    await expect(ask('media', 'https://widget.example.test/')).resolves.toBe(false)
    await expect(ask('openExternal', `${FORGE}/`)).resolves.toBe(false)
  })

  it('empties the partition on an organization switch and hands the new organization over', async () => {
    const guest = attachGuest()
    await open(guest, `${FORGE}/agents/old-org-agent`)
    state.activeOrgId = 'org-b'
    sessionListeners.forEach((listener) => listener())

    await vi.waitFor(() => expect(guest.loads).toHaveLength(2))
    expect(electron.partition.clearStorageData).toHaveBeenCalled()
    expect(electron.partition.clearAuthCache).toHaveBeenCalled()
    expect(tickets()[1].org).toBe('org-b')
    // A page of the previous organization is not reopened, the product's start page is.
    expect(guest.loads[1].body?.get('return_to')).toBe(`${FORGE}/`)
  })

  it('empties the partition on sign-out and leaves an open tab on the product sign-in', async () => {
    const guest = attachGuest()
    await open(guest, `${FORGE}/agents/7`)
    state = { phase: 'signed-out', issuerUrl: ID, activeOrgId: null, provisioning: null }
    sessionListeners.forEach((listener) => listener())

    await vi.waitFor(() => expect(guest.loads).toHaveLength(2))
    expect(electron.partition.clearStorageData).toHaveBeenCalled()
    expect(guest.loads[1]).toEqual({ url: FORGE, body: undefined, headers: undefined })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('signs an open tab in once the provisioning of a new sign-in arrives', async () => {
    const guest = attachGuest()
    const { provisioning } = state
    state = { phase: 'signed-out', issuerUrl: ID, activeOrgId: null, provisioning: null }
    await service.openInGuest(guest.id, `${FORGE}/`, SENDER).catch(() => undefined)
    state = { ...state, phase: 'signed-in', provisioning }
    await open(guest, `${FORGE}/agents/7`)
    guest.loads.length = 0
    fetchFn.mockClear()

    // Era announces the sign-in first; the provisioning follows.
    state = { phase: 'signed-in', issuerUrl: ID, activeOrgId: 'org-a', provisioning: null, provisioningStatus: 'idle' }
    sessionListeners.forEach((listener) => listener())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(guest.loads).toEqual([])

    state = { ...state, provisioning, provisioningStatus: 'ready' }
    stateListeners.forEach((listener) => listener(state))
    await vi.waitFor(() => expect(guest.loads).toHaveLength(1))
    expect(guest.loads[0].url).toBe(ENDPOINT)
    expect(stateListeners.size).toBe(0)
  })

  it('does not let a tab closed mid hand-over hold back the next product', async () => {
    const closed = attachGuest()
    // Electron can leave the load of a destroyed guest unsettled for good.
    closed.loadURL = () => new Promise(() => {})
    const first = open(closed, `${FORGE}/a`)
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))
    closed.isDestroyed = () => true
    closed.emit('destroyed')
    await first

    const next = attachGuest()
    await open(next, `${FORGE}/b`)
    expect(next.loads.map((load) => load.url)).toEqual([ENDPOINT])
  })
})
