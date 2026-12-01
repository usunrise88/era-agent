import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@renderer/i18n/resolver'
import type { ConnectionCheckResult } from '@shared/ipc/schemas/diagnostics'

const mocks = vi.hoisted(() => ({ request: vi.fn() }))

vi.mock('@renderer/ipc', () => ({ ipcApi: { request: mocks.request } }))
vi.mock('@renderer/services/mainWindowNavigation', () => ({ openSettingsTab: vi.fn() }))

import { ConnectionCheckDialog } from '../ConnectionCheckDialog'

const result: ConnectionCheckResult = {
  checkedAt: Date.UTC(2026, 11, 1, 9, 0),
  items: [
    { id: 'model', status: 'ok', state: 'ok', values: { model: 'Demo model' } },
    {
      id: 'mcp',
      status: 'error',
      state: 'stopped',
      failure: 'mcp',
      values: { connected: 0, total: 1, tools: 0 },
      servers: [
        { id: 'server-1', name: 'Demo tools', state: 'error', toolCount: 0, retryStopped: true, error: 'refused' }
      ]
    },
    { id: 'atlas', status: 'error', state: 'failed', failure: 'forbidden', error: 'Admin role required' }
  ]
}

const routes = () => mocks.request.mock.calls.map(([route]) => route)

describe('ConnectionCheckDialog', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.request.mockImplementation(async (route: string) => {
      if (route === 'diagnostics.connection.check') return result
      if (route === 'diagnostics.connection.trial_model') {
        return { checkedAt: 0, modelName: 'Demo model', latencyMs: 1200 }
      }
      return undefined
    })
  })

  const item = async (id: string) => {
    await screen.findByText('Connection attempts stopped')
    return within(document.querySelector<HTMLElement>(`[data-item="${id}"]`)!)
  }

  it('says what each part is doing without sending anything billable', async () => {
    render(<ConnectionCheckDialog open onClose={vi.fn()} />)

    expect((await item('mcp')).getByText('Connected: 0 of 1 · tools: 0')).toBeInTheDocument()
    expect((await item('atlas')).getByText('Access denied')).toBeInTheDocument()
    expect((await item('model')).getByText('Demo model: the gateway answers')).toBeInTheDocument()
    expect(routes()).toEqual(['diagnostics.connection.check'])
  })

  it('sends the trial request only from its button', async () => {
    const user = userEvent.setup()
    render(<ConnectionCheckDialog open onClose={vi.fn()} />)

    await user.click((await item('model')).getByRole('button', { name: 'Trial request' }))

    expect(await screen.findByText('Demo model answered in 1.2 s')).toBeInTheDocument()
    expect(routes()).toEqual(['diagnostics.connection.check', 'diagnostics.connection.trial_model'])
  })

  it('reconnects a stopped server and checks again', async () => {
    const user = userEvent.setup()
    render(<ConnectionCheckDialog open onClose={vi.fn()} />)

    await user.click((await item('mcp')).getByRole('button', { name: 'Reconnect' }))

    await waitFor(() =>
      expect(routes()).toEqual(['diagnostics.connection.check', 'mcp.server.restart', 'diagnostics.connection.check'])
    )
    expect(mocks.request).toHaveBeenCalledWith('mcp.server.restart', { serverId: 'server-1' })
  })
})
