import { renderHook, waitFor } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { type AbsoluteFilePath, FILE_TYPE } from '@shared/types/file'

import { useMessageLeafCapabilities } from '../useMessageLeafCapabilities'

// Keep t() returning raw keys: the renderer setup now initializes real i18n, but
// these assertions embed key strings in the expected display names.
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: vi.fn() },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } })
}))

const { mockPreview, mockSafeOpen, mockLoggerWarn, mockLoggerDebug } = vi.hoisted(() => ({
  mockPreview: vi.fn(),
  mockSafeOpen: vi.fn(),
  mockLoggerWarn: vi.fn(),
  mockLoggerDebug: vi.fn()
}))

vi.mock('@logger', () => ({
  loggerService: {
    withContext: () => ({ warn: mockLoggerWarn, debug: mockLoggerDebug })
  }
}))

const mockOpenProduct = vi.hoisted(() => vi.fn())

vi.mock('@renderer/enterprise/dialogist/useOpenDialogistProduct', () => ({
  useOpenDialogistProduct: () => mockOpenProduct
}))

vi.mock('../useAttachment', () => ({
  useAttachment: () => ({ preview: mockPreview })
}))

vi.mock('@renderer/utils/file/safeOpen', () => ({
  safeOpen: mockSafeOpen
}))

const mockGetPhysicalPath = vi.fn()

const entryTarget = {
  handle: { kind: 'entry', entryId: '019606a0-0000-7000-8000-000000000001' },
  name: 'notes.txt',
  ext: '.txt'
} as const
const pathTarget = {
  handle: { kind: 'path', path: '/tmp/a.txt' as AbsoluteFilePath },
  name: 'a.txt',
  ext: '.txt'
} as const

describe('useMessageLeafCapabilities', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSafeOpen.mockResolvedValue(undefined)
    vi.stubGlobal(
      'window',
      Object.assign(globalThis.window, { api: { file: { getPhysicalPath: mockGetPhysicalPath } } })
    )
  })

  it('hands the attachment handle to safeOpen untouched', async () => {
    const { result } = renderHook(() => useMessageLeafCapabilities({ partsByMessageId: {} }))

    await result.current.openFile?.(pathTarget)

    expect(mockSafeOpen).toHaveBeenCalledWith({ kind: 'path', path: '/tmp/a.txt' })
  })

  it('previews text from the path a path handle already carries', async () => {
    const { result } = renderHook(() => useMessageLeafCapabilities({ partsByMessageId: {} }))

    await result.current.previewFile?.(pathTarget)

    expect(mockPreview).toHaveBeenCalledWith('/tmp/a.txt', 'a.txt', FILE_TYPE.TEXT, '.txt')
    expect(mockSafeOpen).not.toHaveBeenCalled()
  })

  // The renderer must never derive this path itself; Main resolves the entry.
  it('asks Main to resolve an entry handle before previewing text', async () => {
    mockGetPhysicalPath.mockResolvedValue('/data/Application Support/notes.txt')
    const { result } = renderHook(() => useMessageLeafCapabilities({ partsByMessageId: {} }))

    await result.current.previewFile?.(entryTarget)

    expect(mockGetPhysicalPath).toHaveBeenCalledWith({ id: '019606a0-0000-7000-8000-000000000001' })
    expect(mockPreview).toHaveBeenCalledWith('/data/Application Support/notes.txt', 'notes.txt', FILE_TYPE.TEXT, '.txt')
  })

  it('falls back to opening the file when the entry has no resolvable path', async () => {
    mockGetPhysicalPath.mockRejectedValue(new Error('gone'))
    const { result } = renderHook(() => useMessageLeafCapabilities({ partsByMessageId: {} }))

    await result.current.previewFile?.(entryTarget)

    expect(mockPreview).not.toHaveBeenCalled()
    expect(mockSafeOpen).toHaveBeenCalledWith(entryTarget.handle)
  })

  it('opens non-text attachments instead of rendering them inline', async () => {
    const { result } = renderHook(() => useMessageLeafCapabilities({ partsByMessageId: {} }))

    await result.current.previewFile?.({ ...pathTarget, name: 'file.pdf', ext: '.pdf' })

    expect(mockSafeOpen).toHaveBeenCalledWith({ kind: 'path', path: '/tmp/a.txt' })
    expect(mockPreview).not.toHaveBeenCalled()
  })
})

it('sends application links through the typed main route while preserving web window.open', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, data: undefined })
  Object.assign(window.api, { ipcApi: { request } })
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  const { result } = renderHook(() => useMessageLeafCapabilities({ partsByMessageId: {} }))
  await result.current.openExternalUrl?.('obsidian://new?file=Note')
  // The hook also reads the Dialogist sign-in state on mount; only the link requests matter here.
  expect(request.mock.calls.filter(([route]) => route.startsWith('system.'))).toEqual([
    ['system.shell.open_external_website', 'obsidian://new?file=Note']
  ])
  expect(open).not.toHaveBeenCalled()
  await result.current.openExternalUrl?.('http://example.test')
  expect(open).toHaveBeenCalledExactlyOnceWith('http://example.test', '_blank', 'noopener,noreferrer')
  open.mockRestore()
})

it('knows the Dialogist product pages in a reply that made no tool call', async () => {
  const products = [{ id: 'atlas', name: { en: 'Atlas' }, url: 'https://web.acme.test', roles: [], state: 'ready' }]
  Object.assign(window.api, {
    ipcApi: {
      request: vi.fn().mockResolvedValue({ ok: true, data: { phase: 'signed-in', provisioning: { products } } }),
      on: vi.fn(() => () => {})
    }
  })
  const wrapper = ({ children }: PropsWithChildren) => (
    <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
  )
  const { result } = renderHook(() => useMessageLeafCapabilities({ partsByMessageId: {} }), { wrapper })

  await waitFor(() => expect(result.current.openDialogistProductUrl?.('https://web.acme.test/kb/kb-1')).toBe(true))
  expect(mockOpenProduct).toHaveBeenLastCalledWith(products[0], 'https://web.acme.test/kb/kb-1')
  expect(result.current.openDialogistProductUrl?.('https://example.test/page')).toBe(false)
})
