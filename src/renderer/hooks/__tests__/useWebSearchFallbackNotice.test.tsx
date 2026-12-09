import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import enUS from '@renderer/i18n/locales/en-us.json'

vi.mock('@renderer/services/toast', (importOriginal) => importOriginal())
vi.mock('@cherrystudio/ui', async () => import('@cherrystudio/ui/components/primitives/toast'))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) =>
      (enUS[key as keyof typeof enUS] ?? key).replace(/{{(\w+)}}/g, (_, name: string) => values?.[name] ?? '')
  })
}))

import ToastHost from '@renderer/components/ToastHost'
import { toast } from '@renderer/services/toast'

import { useWebSearchFallbackNotice } from '../useWebSearchFallbackNotice'

function Notice() {
  useWebSearchFallbackNotice()
  return <ToastHost />
}

afterEach(() => {
  toast.closeAll()
  vi.restoreAllMocks()
})

function mockIpcEvents() {
  const listeners = new Map<(payload: unknown) => void, string>()
  vi.spyOn(window.api.ipcApi, 'on').mockImplementation((event, callback) => {
    listeners.set(callback, event)
    return () => {
      listeners.delete(callback)
    }
  })
  const emit = (event: string, payload: unknown) =>
    act(() => listeners.forEach((name, listener) => name === event && listener(payload)))
  return { listeners, emit }
}

describe('web search fallback notice', () => {
  it('shows provider names, deduplicates by triple and unsubscribes', async () => {
    const { listeners, emit: emitEvent } = mockIpcEvents()
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const view = render(<Notice />)
    const emit = (payload: unknown) => emitEvent('web_search.fallback', payload)
    const payload = { primaryProviderId: 'deepseek', fallbackProviderId: 'exa-mcp', capability: 'searchKeywords' }
    emit(payload)
    emit(payload)
    const firstNotice = await screen.findAllByText(/DeepSeek.*ExaMCP/)
    expect(firstNotice).toHaveLength(1)
    const firstText = firstNotice[0].textContent
    now += 9_000
    emit(payload)
    expect(screen.getAllByText(/DeepSeek.*ExaMCP/)).toHaveLength(1)
    now += 1_000
    emit({ ...payload, query: 'secret query', url: 'https://secret.example' })
    const notices = await screen.findAllByText(/DeepSeek.*ExaMCP/)
    expect(notices).toHaveLength(2)
    expect(notices[1].textContent).toBe(firstText)
    emit({ ...payload, primaryProviderId: 'jina' })
    expect(await screen.findByText(/Jina.*ExaMCP/i)).toBeTruthy()
    emit({ ...payload, fallbackProviderId: 'fetch' })
    expect(await screen.findByText(/DeepSeek.*Fetch/i)).toBeTruthy()
    emit({ ...payload, capability: 'fetchUrls' })
    expect(await screen.findAllByText(/DeepSeek.*ExaMCP/)).toHaveLength(3)
    view.unmount()
    expect(listeners.size).toBe(0)
  })

  it('tells the user once that search is slowed, and says so differently when the engines blocked it', async () => {
    const { emit } = mockIpcEvents()
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    render(<Notice />)

    emit('web_search.slowed', { blocked: false })
    emit('web_search.slowed', { blocked: false })
    expect(await screen.findAllByText(enUS['message.websearch.slowed'])).toHaveLength(1)

    now += 31_000
    emit('web_search.slowed', { blocked: true })
    expect(await screen.findByText(enUS['message.websearch.slowed_blocked'])).toBeTruthy()
  })
})
