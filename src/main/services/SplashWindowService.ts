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
const SPLASH_SAFETY_TIMEOUT_MS = 30_000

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
      logger.warn('Splash screen HTML asset not found; skipping splash window')
      return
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
      logger.warn('Splash screen safety timeout reached; closing splash window')
      this.close()
    }, this.safetyTimeoutMs)
    this.safetyTimer.unref?.()

    win.once('ready-to-show', () => {
      if (!this.closed && !win.isDestroyed()) {
        win.show()
      }
    })

    win.once('closed', () => {
      this.cleanupTimerAndListeners()
      if (this.window === win) {
        this.window = null
      }
    })

    void win.loadFile(splashHtmlPath).catch((error) => {
      logger.warn('Failed to load splash screen HTML', error as Error)
      this.close()
    })
  }

  public close(): void {
    if (this.closed) return
    this.closed = true
    this.cleanupTimerAndListeners()

    const win = this.window
    this.window = null
    if (!win) return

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
