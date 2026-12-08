import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve as resolvePath } from 'node:path'
import path from 'path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { BaseService } from '@main/core/lifecycle'

const {
  getLoginItemSettingsMock,
  setLoginItemSettingsMock,
  ownDataDirs,
  platform,
  ensureDirMock,
  atomicWriteFileMock,
  removeMock,
  loggerErrorMock
} = vi.hoisted(() => ({
  getLoginItemSettingsMock: vi.fn(),
  setLoginItemSettingsMock: vi.fn(),
  ownDataDirs: { current: false },
  platform: { isDev: false, isLinux: false, isMac: false, isPortable: false, isWin: true },
  ensureDirMock: vi.fn(),
  atomicWriteFileMock: vi.fn(),
  removeMock: vi.fn(),
  loggerErrorMock: vi.fn()
}))

vi.mock('@logger', () => ({
  loggerService: {
    withContext: () => ({ debug: vi.fn(), error: loggerErrorMock, info: vi.fn(), warn: vi.fn() })
  }
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

vi.mock('@main/core/platform', () => platform)
vi.mock('@main/core/paths/dataProfile', () => ({
  getOwnIdentity: () => (ownDataDirs.current ? { appId: 'ru.invented', tempDirName: 'Invented' } : null)
}))
vi.mock('@main/utils/appEdition', () => ({ getApplicationId: () => 'com.kangfenmao.CherryStudio' }))

vi.mock('@main/utils/file', () => ({
  atomicWriteFile: atomicWriteFileMock,
  ensureDir: ensureDirMock,
  remove: removeMock
}))

vi.mock('electron', () => ({
  app: { setLoginItemSettings: setLoginItemSettingsMock, getLoginItemSettings: getLoginItemSettingsMock }
}))

import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'

const { AppService } = await import('../AppService')

const autostartDir = resolvePath('/mock/sys.appdata.autostart')
const desktopFile = path.join(autostartDir, 'cherry-studio.desktop')
const linuxFiles = new Set<string>()
const activeServices: BaseService[] = []

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe('AppService', () => {
  beforeEach(() => {
    BaseService.resetInstances()
    platform.isDev = false
    platform.isLinux = false
    platform.isMac = false
    platform.isPortable = false
    platform.isWin = true
    linuxFiles.clear()
    setLoginItemSettingsMock.mockReset()
    getLoginItemSettingsMock.mockReset()
    ownDataDirs.current = false
    ensureDirMock.mockReset()
    atomicWriteFileMock.mockReset()
    removeMock.mockReset()
    loggerErrorMock.mockReset()
    ensureDirMock.mockResolvedValue(undefined)
    atomicWriteFileMock.mockImplementation(async (target: string) => {
      linuxFiles.add(target)
    })
    removeMock.mockImplementation(async (target: string) => {
      linuxFiles.delete(target)
    })
    MockMainPreferenceServiceUtils.resetMocks()
  })

  afterEach(async () => {
    for (const service of activeServices.splice(0)) {
      await service._doStop()
    }
    vi.unstubAllEnvs()
  })

  it('reconciles the persisted launch-on-boot preference during startup', async () => {
    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', true)
    const service = new AppService()
    activeServices.push(service)

    await service._doInit()

    await vi.waitFor(() => expect(setLoginItemSettingsMock).toHaveBeenCalledOnce())
    expect(setLoginItemSettingsMock).toHaveBeenCalledWith({ openAtLogin: true })
  })

  it.each([
    { entry: 'its own earlier entry', path: process.execPath.toUpperCase(), removed: true },
    { entry: "Cherry Studio's entry", path: 'C:\\Cherry Studio\\Cherry Studio.exe', removed: false }
  ])('installed Era, finding $entry under the shared name, removes only its own', async ({ path, removed }) => {
    ownDataDirs.current = true
    getLoginItemSettingsMock.mockReturnValue({ launchItems: [{ name: 'com.kangfenmao.CherryStudio', path }] })

    await new AppService().setAppLaunchOnBoot(false)

    const removals = setLoginItemSettingsMock.mock.calls.filter(([settings]) => settings.name)
    expect(removals).toEqual(removed ? [[{ openAtLogin: false, name: 'com.kangfenmao.CherryStudio' }]] : [])
  })

  // A portable update is a new file beside the old one, which the 0.4.1 entry still names.
  it.each([
    { entry: 'its own earlier release', file: 'Era-Agent-0.4.1-win-x64-portable.exe', removed: true },
    { entry: 'a Cherry Studio beside it', file: 'Cherry-Studio-2.2.4-win-x64-portable.exe', removed: false }
  ])('portable Era, finding $entry under the shared name, removes only its own', async ({ file, removed }) => {
    ownDataDirs.current = true
    platform.isPortable = true
    const folder = mkdtempSync(path.join(tmpdir(), 'era-portable-autostart-'))
    const current = path.join(folder, 'Era-Agent-0.4.2-win-x64-portable.exe')
    for (const name of [path.basename(current), file]) writeFileSync(path.join(folder, name), '')
    vi.stubEnv('PORTABLE_EXECUTABLE_FILE', current)
    const original = vi.mocked(application.getPath).getMockImplementation()!
    vi.mocked(application.getPath).mockImplementation((key: string, name?: string) =>
      key === 'app.portable_executable' ? current : path.join(folder, name ?? '')
    )
    const registered = path.join(folder, file)
    getLoginItemSettingsMock.mockImplementation(({ path: executable }) => ({
      launchItems: executable === registered ? [{ name: 'com.kangfenmao.CherryStudio', path: registered }] : []
    }))

    await new AppService().setAppLaunchOnBoot(true)

    expect(setLoginItemSettingsMock.mock.calls[0][0]).toEqual({ openAtLogin: true, path: current, args: [] })
    const removals = setLoginItemSettingsMock.mock.calls.filter(([settings]) => settings.name)
    expect(removals).toEqual(removed ? [[{ openAtLogin: false, name: 'com.kangfenmao.CherryStudio' }]] : [])
    vi.mocked(application.getPath).mockImplementation(original)
    rmSync(folder, { recursive: true, force: true })
  })

  it('applies launch-on-boot preference changes to the system', async () => {
    const service = new AppService()
    activeServices.push(service)
    await service._doInit()
    await vi.waitFor(() => expect(setLoginItemSettingsMock).toHaveBeenCalledOnce())
    setLoginItemSettingsMock.mockClear()

    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', true)
    await vi.waitFor(() => expect(setLoginItemSettingsMock).toHaveBeenCalledOnce())

    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', false)
    await vi.waitFor(() => expect(setLoginItemSettingsMock).toHaveBeenCalledTimes(2))
    expect(setLoginItemSettingsMock).toHaveBeenCalledWith({ openAtLogin: true })
    expect(setLoginItemSettingsMock).toHaveBeenNthCalledWith(2, { openAtLogin: false })
  })

  it('serializes Linux updates and converges to the latest preference', async () => {
    platform.isLinux = true
    platform.isWin = false
    const service = new AppService()
    activeServices.push(service)
    await service._doInit()
    await vi.waitFor(() => expect(removeMock).toHaveBeenCalledOnce())
    removeMock.mockClear()

    const writeGate = deferred()
    let writeStarted!: () => void
    const writeStartedPromise = new Promise<void>((resolve) => {
      writeStarted = resolve
    })
    atomicWriteFileMock.mockImplementation(async (target: string) => {
      writeStarted()
      await writeGate.promise
      linuxFiles.add(target)
    })

    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', true)
    await writeStartedPromise
    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', false)
    writeGate.resolve()

    await vi.waitFor(() => expect(removeMock).toHaveBeenCalledOnce())
    expect(linuxFiles.has(desktopFile)).toBe(false)
  })

  it('waits for in-flight Linux updates before stopping and resubscribes on restart', async () => {
    platform.isLinux = true
    platform.isWin = false
    const service = new AppService()
    activeServices.push(service)
    await service._doInit()
    await vi.waitFor(() => expect(removeMock).toHaveBeenCalledOnce())
    removeMock.mockClear()

    const writeGate = deferred()
    let writeStarted!: () => void
    const writeStartedPromise = new Promise<void>((resolve) => {
      writeStarted = resolve
    })
    atomicWriteFileMock.mockImplementation(async (target: string) => {
      writeStarted()
      await writeGate.promise
      linuxFiles.add(target)
    })

    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', true)
    await writeStartedPromise
    let stopped = false
    const stopPromise = service._doStop().then(() => {
      stopped = true
    })
    await Promise.resolve()
    expect(stopped).toBe(false)

    writeGate.resolve()
    await stopPromise
    expect(linuxFiles.has(desktopFile)).toBe(true)

    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', false)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(removeMock).not.toHaveBeenCalled()
    expect(linuxFiles.has(desktopFile)).toBe(true)

    await service._doInit()
    await vi.waitFor(() => expect(removeMock).toHaveBeenCalledOnce())
    expect(linuxFiles.has(desktopFile)).toBe(false)
  })

  it('does not block startup on in-flight Linux reconciliation', async () => {
    platform.isLinux = true
    platform.isWin = false
    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', true)
    const writeGate = deferred()
    let writeStarted!: () => void
    const writeStartedPromise = new Promise<void>((resolve) => {
      writeStarted = resolve
    })
    atomicWriteFileMock.mockImplementation(async (target: string) => {
      writeStarted()
      await writeGate.promise
      linuxFiles.add(target)
    })
    const service = new AppService()
    activeServices.push(service)

    await expect(service._doInit()).resolves.toBeUndefined()
    await writeStartedPromise
    expect(linuxFiles.has(desktopFile)).toBe(false)

    writeGate.resolve()
    await vi.waitFor(() => expect(linuxFiles.has(desktopFile)).toBe(true))
  })

  it('logs reconciler-driven Linux startup failures without blocking initialization', async () => {
    platform.isLinux = true
    platform.isWin = false
    MockMainPreferenceServiceUtils.setPreferenceValue('app.launch_on_boot', true)
    const error = Object.assign(new Error('permission denied'), { code: 'EACCES' })
    ensureDirMock.mockRejectedValueOnce(error)
    const service = new AppService()
    activeServices.push(service)

    await expect(service._doInit()).resolves.toBeUndefined()
    await vi.waitFor(() => expect(loggerErrorMock).toHaveBeenCalledWith('Failed to reconcile launch on boot:', error))

    expect(atomicWriteFileMock).not.toHaveBeenCalled()
  })

  describe('setAppLaunchOnBoot', () => {
    it('propagates Linux autostart directory errors', async () => {
      platform.isLinux = true
      platform.isWin = false
      const error = Object.assign(new Error('permission denied'), { code: 'EACCES' })
      ensureDirMock.mockRejectedValueOnce(error)

      await expect(new AppService().setAppLaunchOnBoot(true)).rejects.toBe(error)

      expect(atomicWriteFileMock).not.toHaveBeenCalled()
    })

    it('propagates Linux atomic desktop file write errors', async () => {
      platform.isLinux = true
      platform.isWin = false
      const error = Object.assign(new Error('read-only file system'), { code: 'EROFS' })
      atomicWriteFileMock.mockRejectedValueOnce(error)

      await expect(new AppService().setAppLaunchOnBoot(true)).rejects.toBe(error)
    })

    it('writes the required Linux desktop entry using the application executable', async () => {
      platform.isLinux = true
      platform.isWin = false

      await new AppService().setAppLaunchOnBoot(true)

      expect(ensureDirMock).toHaveBeenCalledWith(autostartDir)
      expect(atomicWriteFileMock).toHaveBeenCalledWith(desktopFile, expect.any(String))
      const desktopContent = atomicWriteFileMock.mock.calls[0][1]
      expect(desktopContent).toContain('Type=Application')
      expect(desktopContent).toContain(`Exec=${resolvePath('/mock/app.exe_file')}`)
      expect(desktopContent).toContain('X-GNOME-Autostart-enabled=true')
      expect(desktopContent).toContain('Hidden=false')
    })

    it('uses the stable AppImage path in the Linux desktop entry', async () => {
      platform.isLinux = true
      platform.isWin = false
      vi.stubEnv('APPIMAGE', resolvePath('/opt/CherryStudio.AppImage'))

      await new AppService().setAppLaunchOnBoot(true)

      const desktopContent = atomicWriteFileMock.mock.calls[0][1]
      expect(desktopContent).toContain(`Exec=${resolvePath('/opt/CherryStudio.AppImage')}`)
      expect(desktopContent).not.toContain(`Exec=${resolvePath('/mock/app.exe_file')}`)
    })

    it("leaves Cherry Studio's autostart entry alone when the build keeps its own folders", async () => {
      platform.isLinux = true
      platform.isWin = false
      ownDataDirs.current = true
      const ownFile = path.join(autostartDir, 'era-agent.desktop')

      const service = new AppService()
      await service.setAppLaunchOnBoot(true)
      await service.setAppLaunchOnBoot(false)

      expect(atomicWriteFileMock.mock.calls[0][0]).toBe(ownFile)
      // A deb installs under "/opt/Era Agent", so the command must be quoted.
      expect(atomicWriteFileMock.mock.calls[0][1]).toContain(`Exec="${resolvePath('/mock/app.exe_file')}"`)
      expect(removeMock.mock.calls.map(([target]) => target)).toEqual([ownFile])
    })

    it('propagates Linux removal errors', async () => {
      platform.isLinux = true
      platform.isWin = false
      const error = Object.assign(new Error('permission denied'), { code: 'EACCES' })
      removeMock.mockRejectedValueOnce(error)

      await expect(new AppService().setAppLaunchOnBoot(false)).rejects.toBe(error)

      expect(removeMock).toHaveBeenCalledWith(desktopFile)
    })

    it('registers the stable launcher for Windows portable builds', async () => {
      platform.isPortable = true
      vi.stubEnv('PORTABLE_EXECUTABLE_FILE', 'D:\\Apps\\Cherry Studio Portable.exe')

      await new AppService().setAppLaunchOnBoot(true)

      expect(setLoginItemSettingsMock).toHaveBeenCalledWith({
        openAtLogin: true,
        path: 'D:\\Apps\\Cherry Studio Portable.exe',
        args: []
      })
    })

    it('uses Electron defaults for installed Windows builds', async () => {
      vi.stubEnv('PORTABLE_EXECUTABLE_FILE', 'D:\\Apps\\Cherry Studio Portable.exe')

      await new AppService().setAppLaunchOnBoot(false)

      expect(setLoginItemSettingsMock).toHaveBeenCalledWith({ openAtLogin: false })
    })

    it('uses Electron defaults on macOS', async () => {
      platform.isMac = true
      platform.isWin = false

      await new AppService().setAppLaunchOnBoot(true)

      expect(setLoginItemSettingsMock).toHaveBeenCalledWith({ openAtLogin: true })
    })
  })
})
