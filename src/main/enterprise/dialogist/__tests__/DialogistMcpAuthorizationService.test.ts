import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  net: { fetch: vi.fn() }
}))

const mcpServerMock = vi.hoisted(() => ({
  findByIdOrName: vi.fn()
}))

vi.mock('@data/services/McpServerService', () => ({
  mcpServerService: { findByIdOrName: mcpServerMock.findByIdOrName }
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { MockApplicationUtils } from '@test-mocks/main/application'

import { application } from '@application'
import { BaseService } from '@main/core/lifecycle'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

import { DialogistMcpAuthorizationService } from '../DialogistMcpAuthorizationService'

const refreshTools = vi.fn()
const getWindowsByType = vi.fn()
const getWindowId = vi.fn()

function authServiceMock(overrides: Record<string, unknown> = {}) {
  return {
    onStateChanged: vi.fn(() => ({ dispose: vi.fn() })),
    onSessionChanged: vi.fn(() => ({ dispose: vi.fn() })),
    getState: vi.fn(() => ({ phase: 'signed-in', provisioningStatus: 'ready', provisioning: null })),
    ...overrides
  }
}

function dialogistServer() {
  return {
    id: 'mcp-dialogist',
    name: BuiltinMcpServerNames.dialogist,
    type: 'streamableHttp',
    installSource: 'builtin',
    isActive: true,
    baseUrl: 'https://mcp.dialogist.cc/mcp'
  }
}

describe('DialogistMcpAuthorizationService', () => {
  beforeEach(() => {
    BaseService.resetInstances()
    vi.clearAllMocks()
    MockApplicationUtils.resetServices()
    mcpServerMock.findByIdOrName.mockReturnValue(dialogistServer())
    MockApplicationUtils.setService('DialogistAuthService', authServiceMock())
    MockApplicationUtils.setService('McpCatalogService', { refreshTools })
    MockApplicationUtils.setService('WindowManager', {
      getWindowsByType,
      getWindowId
    })
    getWindowsByType.mockReturnValue([])
    getWindowId.mockReturnValue(undefined)
  })

  afterEach(() => {
    MockApplicationUtils.resetServices()
  })

  it('auto-starts authorization once at ready', async () => {
    const hasTokens = vi.fn().mockResolvedValue(false)
    const service = new DialogistMcpAuthorizationService({ hasTokens })
    await service.autoStartIfNeeded()
    await service.autoStartIfNeeded()

    expect(refreshTools).toHaveBeenCalledTimes(1)
    expect(refreshTools).toHaveBeenCalledWith('mcp-dialogist', undefined)
  })

  it('does not authorize when the server already holds OAuth tokens', async () => {
    const hasTokens = vi.fn().mockResolvedValue(true)
    const service = new DialogistMcpAuthorizationService({ hasTokens })

    await service.autoStartIfNeeded()

    expect(refreshTools).not.toHaveBeenCalled()
  })

  it('skips a missing or disabled server without failing', async () => {
    mcpServerMock.findByIdOrName.mockReturnValue(undefined)
    const service = new DialogistMcpAuthorizationService({ hasTokens: vi.fn().mockResolvedValue(false) })

    await expect(service.autoStartIfNeeded()).resolves.toBeUndefined()

    mcpServerMock.findByIdOrName.mockReturnValue({ ...dialogistServer(), isActive: false })
    await expect(service.autoStartIfNeeded()).resolves.toBeUndefined()

    expect(refreshTools).not.toHaveBeenCalled()
  })

  it('broadcasts a failure toast but does not throw when authorization errors', async () => {
    refreshTools.mockRejectedValue(new Error('boom'))
    const service = new DialogistMcpAuthorizationService({ hasTokens: vi.fn().mockResolvedValue(false) })

    await expect(service.autoStartIfNeeded()).resolves.toBeUndefined()

    const ipc = application.get('IpcApiService')
    expect(ipc.broadcastToType).toHaveBeenCalledWith('main', 'dialogist.mcp.authorization_failed', {
      message: 'boom'
    })
  })

  it('re-arms the guard after a signed-out transition', async () => {
    let stateListener: ((state: unknown) => void) | undefined
    MockApplicationUtils.setService(
      'DialogistAuthService',
      authServiceMock({
        onStateChanged: vi.fn((listener: (state: unknown) => void) => {
          stateListener = listener
          return { dispose: vi.fn() }
        })
      })
    )

    const hasTokens = vi.fn().mockResolvedValue(false)
    const service = new DialogistMcpAuthorizationService({ hasTokens })
    await service._doInit()

    stateListener?.({ phase: 'signed-in', provisioningStatus: 'ready' })
    await vi.waitFor(() => expect(refreshTools).toHaveBeenCalledTimes(1))

    // A second ready broadcast in the same session must not re-trigger.
    stateListener?.({ phase: 'signed-in', provisioningStatus: 'ready' })
    expect(refreshTools).toHaveBeenCalledTimes(1)

    // Signing out and back in is a new session → the guard re-arms.
    stateListener?.({ phase: 'signed-out', provisioningStatus: 'idle' })
    stateListener?.({ phase: 'signed-in', provisioningStatus: 'ready' })
    await vi.waitFor(() => expect(refreshTools).toHaveBeenCalledTimes(2))
  })
})
