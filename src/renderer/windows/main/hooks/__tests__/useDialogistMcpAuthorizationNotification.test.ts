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

  it('keeps the original message under details and offers the report when authorization fails', () => {
    let emitFailed: ((payload: { message: string }) => void) | undefined
    mockUseIpcOn.mockImplementation((event: string, handler: (payload: { message: string }) => void) => {
      if (event === 'dialogist.mcp.authorization_failed') emitFailed = handler
    })

    renderHook(() => useDialogistMcpAuthorizationNotification())

    expect(mockUseIpcOn).toHaveBeenCalledWith('dialogist.mcp.authorization_failed', expect.any(Function))

    act(() => {
      emitFailed?.({ message: 'OAuth metadata unavailable' })
    })

    expect(toast.error).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'dialogist.mcp.authorization_failed',
        details: 'OAuth metadata unavailable',
        secondaryAction: expect.objectContaining({ onClick: expect.any(Function) })
      })
    )
  })
})
