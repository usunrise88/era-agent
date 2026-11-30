import { MockUseDataApiUtils } from '@test-mocks/renderer/useDataApi'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { BUILTIN_AGENT_ROLE } from '@shared/ai/builtinAgent'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import { AtlasAgentsDialog } from '../AtlasAgentsDialog'

const agent = (id: string, name: string, knowledgeBaseIds: string[], role?: string) => ({
  id,
  name,
  knowledgeBaseIds,
  configuration: role ? { builtin_role: role } : {}
})

describe('AtlasAgentsDialog', () => {
  const patch = vi.fn()

  beforeEach(() => {
    MockUseDataApiUtils.resetMocks()
    patch.mockReset().mockResolvedValue({ id: 'saved', configuration: {} })
    MockUseDataApiUtils.mockQueryData('/agents', {
      items: [
        agent('agent-shift', 'Помощник смены', ['kb-other']),
        agent('agent-stock', 'Склад', ['kb-1', 'kb-other']),
        agent('agent-general', 'General Agent', [], BUILTIN_AGENT_ROLE.ASSISTANT),
        agent('agent-support', 'Support', [], BUILTIN_AGENT_ROLE.SUPPORT)
      ],
      total: 4,
      page: 1
    } as never)
    MockUseDataApiUtils.mockMutationWithTrigger('PATCH', '/agents/:agentId', patch)
  })

  const open = () => render(<AtlasAgentsDialog open base={{ id: 'kb-1', name: 'Регламенты' }} onOpenChange={vi.fn()} />)
  const box = (name: string) => screen.getByRole('checkbox', { name })

  it('ticks the connected Agents, locks the one that searches everything and hides sealed ones', () => {
    open()

    expect(box('Помощник смены')).not.toBeChecked()
    expect(box('Склад')).toBeChecked()
    expect(box('General Agent')).toBeChecked()
    expect(box('General Agent')).toBeDisabled()
    expect(screen.queryByRole('checkbox', { name: 'Support' })).not.toBeInTheDocument()
  })

  it('connects and disconnects this base only, keeping the other bindings', async () => {
    const user = userEvent.setup()
    open()

    await user.click(box('Помощник смены'))
    await waitFor(() =>
      expect(patch).toHaveBeenLastCalledWith({
        params: { agentId: 'agent-shift' },
        body: { knowledgeBaseIds: ['kb-other', 'kb-1'] }
      })
    )

    await user.click(box('Склад'))
    await waitFor(() =>
      expect(patch).toHaveBeenLastCalledWith({
        params: { agentId: 'agent-stock' },
        body: { knowledgeBaseIds: ['kb-other'] }
      })
    )
  })
})
