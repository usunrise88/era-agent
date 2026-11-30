import { MockUseCacheUtils } from '@test-mocks/renderer/useCache'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PropsWithChildren } from 'react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EVENT_NAMES, EventEmitter } from '@renderer/services/EventService'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import { DialogistStarters } from '../DialogistStarters'

const requestMock = vi.mocked(window.api.ipcApi.request)

function show(phase: 'signed-in' | 'signed-out', starters: string[]) {
  requestMock.mockImplementation(async (route: string) => ({
    ok: true as const,
    data:
      route === 'dialogist.auth.get_state'
        ? { phase, activeOrgId: 'org-1' }
        : { serverId: 'mcp-dialogist', starters: [...starters] }
  }))
  const wrapper = ({ children }: PropsWithChildren) => (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
  )
  return render(<DialogistStarters agentId="agent-1" topicId="agent-session:s1" />, { wrapper })
}

describe('DialogistStarters', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    MockUseCacheUtils.resetMocks()
  })

  it('puts the picked question into that conversation’s composer', async () => {
    const prefilled = vi.fn()
    const stop = EventEmitter.on(EVENT_NAMES.PREFILL_COMPOSER, prefilled)
    show('signed-in', ['atlas_bases', 'forge_agents'])

    await userEvent.click(await screen.findByRole('button', { name: /dialogist_starters\.atlas_bases/ }))

    expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(prefilled).toHaveBeenCalledWith({
      topicId: 'agent-session:s1',
      text: 'agent.dialogist_starters.atlas_bases'
    })
    expect(requestMock).toHaveBeenCalledWith('dialogist.starters.list', { agentId: 'agent-1' })
    stop()
  })

  it('asks again once the Dialogist server connects', async () => {
    const starters: string[] = []
    const view = show('signed-in', starters)
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.starters.list', { agentId: 'agent-1' }))
    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    starters.push('atlas_bases')
    MockUseCacheUtils.setSharedCacheValue('mcp.status.mcp-dialogist', { state: 'connected', lastCheckedAt: 1 })
    view.rerender(<DialogistStarters agentId="agent-1" topicId="agent-session:s1" />)

    expect(await screen.findByRole('button', { name: /dialogist_starters\.atlas_bases/ })).toBeInTheDocument()
  })

  it.each([
    ['nothing is offered to this Agent', 'signed-in', []],
    ['signed out', 'signed-out', ['atlas_bases']]
  ] as const)('draws nothing when %s', async (_case, phase, starters) => {
    const { container } = show(phase, [...starters])

    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('dialogist.auth.get_state', undefined))
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(container).toBeEmptyDOMElement()
  })
})
