import { UnauthorizedError } from '@modelcontextprotocol/client'
import { MockMainCacheServiceUtils } from '@test-mocks/main/CacheService'
import { net } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BaseService } from '@main/core/lifecycle'
import type { McpServer } from '@shared/data/types/mcpServer'

const mocks = vi.hoisted(() => ({
  refreshTools: vi.fn(),
  broadcastToType: vi.fn(),
  createExternal: vi.fn(),
  getById: vi.fn()
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory({
    McpCatalogService: { refreshTools: mocks.refreshTools, clearSharedToolsCache: vi.fn() },
    IpcApiService: { send: vi.fn(), broadcastToType: mocks.broadcastToType }
  } as Record<string, unknown>)
})
vi.mock('../connections/ExternalMcpConnection', () => ({ createExternalMcpConnection: mocks.createExternal }))
vi.mock('@data/services/McpServerService', () => ({
  mcpServerService: { getById: mocks.getById, onChanged: vi.fn(() => ({ dispose: vi.fn() })) }
}))

const { McpRuntimeService } = await import('../McpRuntimeService')

const server = {
  id: 'server-1',
  name: 'Demo tools',
  type: 'streamableHttp',
  baseUrl: 'https://tools.example.test/mcp',
  isActive: true
} as McpServer

const refused = () => new Error('net::ERR_CONNECTION_REFUSED')
const online = vi.fn()
const answers = (status: number) => vi.mocked(net.fetch).mockResolvedValue(new Response(null, { status }))
const unreachable = () => vi.mocked(net.fetch).mockRejectedValue(refused())
const status = () => MockMainCacheServiceUtils.getSharedCacheValue('mcp.status.server-1')

const POLL_MS = 30_000

describe('McpRuntimeService after a server gives up', () => {
  let service: InstanceType<typeof McpRuntimeService>

  /** Uses up every attempt, each after its retry delay. */
  const exhaust = async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await service.listTools('server-1').catch(() => undefined)
      await vi.advanceTimersByTimeAsync(5 * 60_000)
    }
  }

  beforeEach(async () => {
    BaseService.resetInstances()
    vi.useFakeTimers()
    MockMainCacheServiceUtils.resetMocks()
    vi.clearAllMocks()
    Object.assign(net, { isOnline: online })
    online.mockReturnValue(true)
    mocks.getById.mockReturnValue(server)
    mocks.createExternal.mockRejectedValue(refused())
    mocks.refreshTools.mockResolvedValue(undefined)
    unreachable()
    service = new McpRuntimeService()
    await service._doInit()
  })

  afterEach(async () => {
    await service._doStop()
    vi.useRealTimers()
  })

  it('says so once, in the status and to the main window', async () => {
    await exhaust()
    await service.listTools('server-1').catch(() => undefined)

    expect(status()).toMatchObject({ state: 'error', retryStopped: true })
    expect(mocks.createExternal).toHaveBeenCalledTimes(5)
    const notices = mocks.broadcastToType.mock.calls.filter(([, event]) => event === 'mcp.server.retries_stopped')
    expect(notices.map(([, , payload]) => payload)).toEqual([{ serverId: 'server-1', name: 'Demo tools' }])
  })

  it('reconnects once the server can be reached again, and not before', async () => {
    await exhaust()
    await vi.advanceTimersByTimeAsync(3 * POLL_MS)
    expect(mocks.refreshTools).not.toHaveBeenCalled()

    // 401 without a token still means the way to the server is open.
    answers(401)
    await vi.advanceTimersByTimeAsync(POLL_MS)

    expect(mocks.refreshTools).toHaveBeenCalledExactlyOnceWith('server-1')
  })

  it('reconnects when the network returns', async () => {
    await exhaust()
    answers(200)
    online.mockReturnValue(false)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(mocks.refreshTools).not.toHaveBeenCalled()

    online.mockReturnValue(true)
    await vi.advanceTimersByTimeAsync(POLL_MS)

    expect(mocks.refreshTools).toHaveBeenCalledWith('server-1')
  })

  it('treats a gateway error as still unreachable', async () => {
    await exhaust()
    answers(503)
    await vi.advanceTimersByTimeAsync(3 * POLL_MS)

    expect(mocks.refreshTools).not.toHaveBeenCalled()
  })

  it('waits for the person when the server refused the sign-in', async () => {
    mocks.createExternal.mockRejectedValue(new UnauthorizedError('sign-in required'))
    await service.listTools('server-1').catch(() => undefined)
    answers(200)
    online.mockReturnValue(false)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    online.mockReturnValue(true)
    await vi.advanceTimersByTimeAsync(POLL_MS)

    expect(mocks.refreshTools).not.toHaveBeenCalled()
    expect(status()).toMatchObject({ retryStopped: true })
    expect(mocks.broadcastToType).not.toHaveBeenCalledWith(
      expect.anything(),
      'mcp.server.retries_stopped',
      expect.anything()
    )
  })
})
