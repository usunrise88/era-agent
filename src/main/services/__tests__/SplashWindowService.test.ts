import path from 'node:path'

import { app, BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'

import { SplashWindowService } from '../SplashWindowService'

describe('SplashWindowService', () => {
  const createdWindows: Array<{
    options: Electron.BrowserWindowConstructorOptions
    listeners: Map<string, Array<(...args: unknown[]) => void>>
    emit: (event: string, ...args: unknown[]) => void
    loadFile: ReturnType<typeof vi.fn>
    show: ReturnType<typeof vi.fn>
    hide: ReturnType<typeof vi.fn>
    destroy: ReturnType<typeof vi.fn>
    isDestroyed: ReturnType<typeof vi.fn>
  }> = []

  beforeEach(() => {
    createdWindows.length = 0
    vi.useFakeTimers()

    vi.spyOn(application, 'getPath').mockImplementation((key) => {
      if (key === 'app.root.resources') return path.resolve(process.cwd(), 'resources')
      return `/mock/${String(key)}`
    })

    vi.mocked(BrowserWindow).mockImplementation(function MockSplashBrowserWindow(
      this: unknown,
      options?: Electron.BrowserWindowConstructorOptions
    ) {
      const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
      let destroyed = false
      const instance = {
        options: options ?? {},
        listeners,
        emit: (event: string, ...args: unknown[]) => {
          const handlers = listeners.get(event) ?? []
          for (const handler of [...handlers]) {
            handler(...args)
          }
        },
        once: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
          const list = listeners.get(event) ?? []
          listeners.set(event, [...list, handler])
        }),
        on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
          const list = listeners.get(event) ?? []
          listeners.set(event, [...list, handler])
        }),
        loadFile: vi.fn().mockResolvedValue(undefined),
        show: vi.fn(),
        hide: vi.fn(),
        destroy: vi.fn(() => {
          destroyed = true
          instance.emit('closed')
        }),
        isDestroyed: vi.fn(() => destroyed)
      }
      createdWindows.push(instance)
      return instance as unknown as Electron.BrowserWindow
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('creates a transparent frameless centered splash window early and shows it on ready-to-show', () => {
    const service = new SplashWindowService({
      env: { NODE_ENV: 'production' },
      argv: ['era-agent']
    })

    service.show()

    expect(createdWindows).toHaveLength(1)
    const win = createdWindows[0]
    expect(win.options).toMatchObject({
      width: 280,
      height: 280,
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
    expect(win.loadFile).toHaveBeenCalledWith(path.resolve(process.cwd(), 'resources', 'splash', 'index.html'))
    expect(win.show).not.toHaveBeenCalled()

    win.emit('ready-to-show')
    expect(win.show).toHaveBeenCalledOnce()
    expect(service.isOpen()).toBe(true)

    // The splash is held for a perceptible minimum; the close is deferred, not dropped.
    service.close()
    expect(win.destroy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_200)
    expect(win.hide).toHaveBeenCalledOnce()
    expect(win.destroy).toHaveBeenCalledOnce()
    expect(service.isOpen()).toBe(false)
  })

  it('disables splash creation in test, ERA_DISABLE_SPLASH, and headless/e2e environments', () => {
    const testEnvService = new SplashWindowService({ env: { NODE_ENV: 'test' }, argv: [] })
    const vitestEnvService = new SplashWindowService({ env: { NODE_ENV: 'production', VITEST: 'true' }, argv: [] })
    const optOutService = new SplashWindowService({
      env: { NODE_ENV: 'production', ERA_DISABLE_SPLASH: '1' },
      argv: []
    })
    const e2eEnvService = new SplashWindowService({
      env: { NODE_ENV: 'production', CHERRY_E2E: '1' },
      argv: []
    })
    const headlessArgService = new SplashWindowService({
      env: { NODE_ENV: 'production' },
      argv: ['era-agent', '--headless']
    })

    for (const svc of [testEnvService, vitestEnvService, optOutService, e2eEnvService, headlessArgService]) {
      expect(svc.isDisabled()).toBe(true)
      svc.show()
    }
    expect(createdWindows).toHaveLength(0)
  })

  it('guards against double close and ignores show() after close()', () => {
    const service = new SplashWindowService({
      env: { NODE_ENV: 'production' },
      argv: ['era-agent']
    })

    service.show()
    expect(createdWindows).toHaveLength(1)
    const win = createdWindows[0]

    service.close()
    service.close()
    expect(win.hide).toHaveBeenCalledOnce()
    expect(win.destroy).toHaveBeenCalledOnce()

    // Main window became ready or service already closed -> subsequent show() is a no-op
    service.show()
    expect(createdWindows).toHaveLength(1)
  })

  it('closes automatically when the safety timeout elapses or app emits before-quit', () => {
    const timeoutService = new SplashWindowService({
      safetyTimeoutMs: 5_000,
      env: { NODE_ENV: 'production' },
      argv: ['era-agent']
    })

    timeoutService.show()
    const firstWin = createdWindows[0]
    vi.advanceTimersByTime(5_000)
    expect(firstWin.destroy).toHaveBeenCalledOnce()
    expect(timeoutService.isOpen()).toBe(false)

    vi.mocked(app.once).mockClear()
    const quitService = new SplashWindowService({
      env: { NODE_ENV: 'production' },
      argv: ['era-agent']
    })
    quitService.show()
    const secondWin = createdWindows[1]
    const beforeQuitCall = vi.mocked(app.once).mock.calls.find(([event]) => (event as string) === 'before-quit')
    expect(beforeQuitCall).toBeDefined()
    beforeQuitCall?.[1]?.()
    expect(secondWin.destroy).toHaveBeenCalledOnce()
    expect(quitService.isOpen()).toBe(false)
  })
})
