import { afterEach, describe, expect, it, vi } from 'vitest'

const originalGetSystemVersion = process.getSystemVersion

async function loadWindowUtil({ isWin, systemVersion = '' }: { isWin: boolean; systemVersion?: string }) {
  vi.resetModules()
  vi.doMock('@main/core/platform', () => ({
    isDev: false,
    isWin
  }))

  const getSystemVersionMock = vi.fn(() => systemVersion)
  Object.defineProperty(process, 'getSystemVersion', {
    value: getSystemVersionMock,
    configurable: true
  })

  const windowUtil = await import('../windowUtil')
  return { ...windowUtil }
}

afterEach(() => {
  vi.resetModules()
  vi.restoreAllMocks()
  vi.doUnmock('@main/core/platform')

  Object.defineProperty(process, 'getSystemVersion', {
    value: originalGetSystemVersion,
    configurable: true
  })
})

describe('getWindowsBackgroundMaterial', () => {
  it('returns undefined below the Windows 11 22H2 build threshold', async () => {
    const { getWindowsBackgroundMaterial } = await loadWindowUtil({
      isWin: true,
      systemVersion: '10.0.22000'
    })

    expect(getWindowsBackgroundMaterial()).toBeUndefined()
  })

  it('returns undefined when the system version cannot be parsed', async () => {
    const { getWindowsBackgroundMaterial } = await loadWindowUtil({
      isWin: true,
      systemVersion: 'Windows 11'
    })

    expect(getWindowsBackgroundMaterial()).toBeUndefined()
  })

  it('returns undefined on non-Windows platforms', async () => {
    const { getWindowsBackgroundMaterial } = await loadWindowUtil({
      isWin: false,
      systemVersion: '10.0.22621'
    })

    expect(getWindowsBackgroundMaterial()).toBeUndefined()
  })
})

describe('resolveWindowBackgroundMaterial', () => {
  it('forces an opaque window when transparency is off, even on a mica-capable build', async () => {
    const { resolveWindowBackgroundMaterial } = await loadWindowUtil({
      isWin: true,
      systemVersion: '10.0.22621'
    })

    expect(resolveWindowBackgroundMaterial('off')).toBeUndefined()
  })

  it('follows platform capability for auto on Windows 11 22H2+', async () => {
    const { resolveWindowBackgroundMaterial } = await loadWindowUtil({
      isWin: true,
      systemVersion: '10.0.22621'
    })

    expect(resolveWindowBackgroundMaterial('auto')).toBe('mica')
  })

  it('falls back to opaque for auto below the Windows 11 22H2 build threshold', async () => {
    const { resolveWindowBackgroundMaterial } = await loadWindowUtil({
      isWin: true,
      systemVersion: '10.0.22000'
    })

    expect(resolveWindowBackgroundMaterial('auto')).toBeUndefined()
  })

  it('treats an unset preference like auto', async () => {
    const { resolveWindowBackgroundMaterial } = await loadWindowUtil({
      isWin: true,
      systemVersion: '10.0.22621'
    })

    expect(resolveWindowBackgroundMaterial(undefined)).toBe('mica')
  })
})
