import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { toast } from '@renderer/services/toast'

import { useDialogistMcpAuthorizationNotification } from '../useDialogistMcpAuthorizationNotification'

const mockUseIpcOn = vi.hoisted(() => vi.fn())

vi.mock('@renderer/ipc', () => ({
  useIpcOn: mockUseIpcOn
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))

vi.mock('@renderer/services/toast', () => ({
  toast: { error: vi.fn() }
}))

describe('useDialogistMcpAuthorizationNotification', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows an error toast with the translated title and original message on dialogist.mcp.authorization_failed', () => {
    let emitFailed: ((payload: { message: string }) => void) | undefined
    mockUseIpcOn.mockImplementation((event: string, handler: (payload: { message: string }) => void) => {
      if (event === 'dialogist.mcp.authorization_failed') emitFailed = handler
    })

    renderHook(() => useDialogistMcpAuthorizationNotification())

    expect(mockUseIpcOn).toHaveBeenCalledWith('dialogist.mcp.authorization_failed', expect.any(Function))

    act(() => {
      emitFailed?.({ message: 'OAuth metadata unavailable' })
    })

    expect(toast.error).toHaveBeenCalledWith({
      title: 'dialogist.mcp.authorization_failed',
      description: 'OAuth metadata unavailable'
    })
  })
})
