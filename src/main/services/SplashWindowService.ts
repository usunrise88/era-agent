import fs from 'node:fs'
import path from 'node:path'

import { app, BrowserWindow } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { toAsarUnpackedPath } from '@main/utils/asar'
import { getActiveBrand } from '@shared/utils/brand'

const logger = loggerService.withContext('SplashWindowService')

const SPLASH_WIDTH = 280
const SPLASH_HEIGHT = 280
const SPLASH_SAFETY_TIMEOUT_MS = 60_000
/**
 * The splash is the only feedback while the app boots. On a fast machine bootstrap can
 * finish in under a second, so a splash that appears and vanishes in <1s reads as "no
 * splash at all" (a real complaint on the portable build). Keep it on screen long enough
 * to be perceived; the safety timeout still wins for very slow starts.
 */
const SPLASH_MIN_VISIBLE_MS = 1_200

/**
 * Inline stand-in used when the bundled HTML/video asset is missing (a bad package, or a
 * platform where `resources/splash` was not unpacked). A dark, borderless mark is better
 * than an invisible startup: the user sees that the app is alive.
 */
const FALLBACK_SPLASH_HTML = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;display:flex;align-items:center;justify-content:center;
-webkit-user-select:none}
.mark{width:120px;height:120px;border-radius:28px;background:radial-gradient(circle at 30% 25%,#f2605a,#e6372d 55%,#7f1111);
display:flex;align-items:center;justify-content:center;box-shadow:0 12px 40px rgba(0,0,0,.45);
font:600 44px/1 system-ui,sans-serif;color:#fff;animation:pulse 1.8s ease-in-out infinite}
@keyframes pulse{0%,100%{opacity:.72;transform:scale(.97)}50%{opacity:1;transform:scale(1)}}
</style></head><body><div class="mark">Era</div></body></html>`

export interface SplashWindowOptions {
  safetyTimeoutMs?: number
  env?: NodeJS.ProcessEnv
  argv?: readonly string[]
}

/**
 * Lightweight pre-bootstrap splash screen showing Era Agent's transparent 3D
 * spinning logo immediately after `app.whenReady()`, before database, services,
 * and the main React renderer finish initializing.
 */
export class SplashWindowService {
  private window: BrowserWindow | null = null
  private shownAt: number | null = null
  private closed = false
  private safetyTimer: ReturnType<typeof setTimeout> | null = null
  private readonly safetyTimeoutMs: number
  private readonly env: NodeJS.ProcessEnv
  private readonly argv: readonly string[]
  private readonly boundBeforeQuit = () => {
    this.close()
  }

  constructor(options: SplashWindowOptions = {}) {
    this.safetyTimeoutMs = options.safetyTimeoutMs ?? SPLASH_SAFETY_TIMEOUT_MS
    this.env = options.env ?? process.env
    this.argv = options.argv ?? process.argv
  }

  public isDisabled(): boolean {
    if (getActiveBrand().id !== 'era') return true
    if (this.env.NODE_ENV === 'test' || Boolean(this.env.VITEST)) return true
    if (this.env.ERA_DISABLE_SPLASH === '1') return true
    if (this.env.CHERRY_E2E === '1') return true
    return this.argv.some((arg) => arg === '--headless' || arg.startsWith('--e2e'))
  }

  public isOpen(): boolean {
    return Boolean(this.window && !this.window.isDestroyed())
  }

  public show(): void {
    if (this.closed || this.window || this.isDisabled()) return

    const splashHtmlPath = this.resolveSplashHtmlPath()
    if (!splashHtmlPath) {
      // Not a reason to leave the user staring at nothing for the whole bootstrap.
      logger.warn('Splash screen HTML asset not found; using the inline fallback mark')
    }

    const win = new BrowserWindow({
      width: SPLASH_WIDTH,
      height: SPLASH_HEIGHT,
      center: true,
      transparent: true,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    })

    this.window = win
    app.once('before-quit', this.boundBeforeQuit)

    this.safetyTimer = setTimeout(() => {
      logger.warn('Splash screen safety timeout reached; closing splash window', {
        safetyTimeoutMs: this.safetyTimeoutMs
      })
      this.close()
    }, this.safetyTimeoutMs)
    this.safetyTimer.unref?.()

    // `ready-to-show` is not guaranteed for transparent windows on every Windows GPU
    // configuration, so the load finishing is enough to reveal the window. `show()` is
    // idempotent here: whichever signal arrives first wins, the other is ignored.
    let revealed = false
    const reveal = (reason: 'ready-to-show' | 'loaded') => {
      if (revealed || this.closed || win.isDestroyed()) return
      revealed = true
      this.shownAt = Date.now()
      win.show()
      logger.info('Splash window shown', { reason, source: splashHtmlPath ?? 'inline-fallback' })
    }
    win.once('ready-to-show', () => reveal('ready-to-show'))

    win.once('closed', () => {
      this.cleanupTimerAndListeners()
      if (this.window === win) {
        this.window = null
      }
    })

    const load = splashHtmlPath
      ? win.loadFile(splashHtmlPath)
      : win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(FALLBACK_SPLASH_HTML)}`)

    void load
      .then(() => reveal('loaded'))
      .catch((error) => {
        logger.warn('Failed to load splash screen HTML', error as Error)
        this.close()
      })
  }

  public close(): void {
    if (this.closed) return

    // Hold the splash for a perceptible minimum before honouring the first close request.
    if (this.window && this.shownAt !== null) {
      const remaining = SPLASH_MIN_VISIBLE_MS - (Date.now() - this.shownAt)
      if (remaining > 0) {
        const timer = setTimeout(() => this.close(), remaining)
        timer.unref?.()
        logger.info('Splash window kept for the minimum visible time', { remainingMs: remaining })
        return
      }
    }

    this.closed = true
    this.cleanupTimerAndListeners()

    const win = this.window
    this.window = null
    if (!win) return
    logger.info('Splash window closed')

    try {
      if (!win.isDestroyed()) {
        win.hide()
        win.destroy()
      }
    } catch (error) {
      logger.warn('Error destroying splash window', error as Error)
    }
  }

  private cleanupTimerAndListeners(): void {
    if (this.safetyTimer) {
      clearTimeout(this.safetyTimer)
      this.safetyTimer = null
    }
    app.removeListener('before-quit', this.boundBeforeQuit)
  }

  private resolveSplashHtmlPath(): string | null {
    const resourceHtmlPath = path.join(application.getPath('app.root.resources'), 'splash', 'index.html')
    const unpackedHtmlPath = toAsarUnpackedPath(resourceHtmlPath)
    if (fs.existsSync(unpackedHtmlPath)) return unpackedHtmlPath
    if (fs.existsSync(resourceHtmlPath)) return resourceHtmlPath
    return null
  }
}

export const splashWindowService = new SplashWindowService()
