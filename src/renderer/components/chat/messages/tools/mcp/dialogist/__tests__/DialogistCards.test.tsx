import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@renderer/i18n/resolver'
import { buildDialogistCard, DIALOGIST_CARD_KEY } from '@shared/ai/dialogist'
import type { CherryMessagePart } from '@shared/data/types/message'

import { DialogistCards } from '../DialogistCards'

// Every payload is invented; the part layout is the one the agent runtime stores.
const SERVER = 'server-dialogist'
const ID = '0197a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b'

const openExternalUrl = vi.fn()
const openDialogistProductUrl = vi.fn((url: string) => url.startsWith('https://atlas.example.com'))
const getResult = vi.fn()

vi.mock('@renderer/components/chat/messages/MessageListProvider', () => ({
  useOptionalMessageListUi: () => ({
    isDialogistServer: (serverId: string) => serverId === SERVER,
    getDialogistProductUrl: (product: string) => (product === 'atlas' ? 'https://atlas.example.com' : undefined)
  }),
  useOptionalMessageListActions: () => ({ openExternalUrl, openDialogistProductUrl }),
  useOptionalMessageListTopicId: () => 'agent-session:s',
  useMessageRenderConfig: () => ({})
}))
vi.mock('@renderer/hooks/useToolResult', () => ({ useToolResult: (...args: unknown[]) => getResult(...args) }))
vi.unmock('@cherrystudio/ui')

interface Options {
  state?: string
  serverId?: string
  output?: unknown
  card?: unknown
  errorText?: string
  input?: Record<string, unknown>
}

function part(tool: string, options: Options = {}, callId = tool): CherryMessagePart {
  const { state = 'output-available', serverId = SERVER, output, card, errorText, input = {} } = options
  return {
    type: 'dynamic-tool',
    toolName: `mcp__x__${tool}`,
    toolCallId: callId,
    state,
    input,
    providerExecuted: true,
    callProviderMetadata: {
      cherry: { transport: 'pi-agent', tool: { type: 'mcp', name: tool, serverId, serverName: '@cherry/dialogist' } }
    },
    ...(output !== undefined && { output }),
    ...(errorText !== undefined && { errorText }),
    ...(card !== undefined && { resultProviderMetadata: { cherry: { [DIALOGIST_CARD_KEY]: card } } })
  } as unknown as CherryMessagePart
}

const stored = (tool: string, payload: unknown, args?: unknown) => ({
  output: 'cut off [MCP result truncated: …]',
  card: buildDialogistCard(tool, payload, args)
})

function renderCards(parts: CherryMessagePart[], isActive = false) {
  return render(
    <DialogistCards
      messageId="message-1"
      isActive={isActive}
      entries={parts.map((value, index) => ({ part: value, index }))}
    />
  )
}

const bases = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: ID,
    name: `База ${index + 1}`,
    status: index === 1 ? 'error' : 'active',
    active: index !== 2,
    chunk_count: 3
  }))

beforeEach(async () => {
  await i18n.changeLanguage('en-US')
  getResult.mockReturnValue({ output: undefined, isLoading: false })
})
afterEach(() => {
  vi.clearAllMocks()
})

describe('DialogistCards', () => {
  it('shows the stored card although the stored output no longer parses', () => {
    renderCards([part('atlas_kb_list', stored('atlas_kb_list', { result: bases(2) }))])

    expect(screen.getByRole('region', { name: 'Knowledge bases' })).toHaveTextContent('База 1')
    expect(screen.getByText('Atlas · 2 bases')).toBeInTheDocument()
    expect(screen.queryByText(ID)).not.toBeInTheDocument()
  })

  it('names each state exactly, so switched off never reads as ready', () => {
    renderCards([part('atlas_kb_list', stored('atlas_kb_list', { result: bases(3) }))])

    const rows = screen.getAllByRole('listitem')
    const tone = (row: number, label: string) => within(rows[row]).getByText(label).closest('[data-tone]')
    expect(tone(0, 'Ready')).toHaveAttribute('data-tone', 'ok')
    expect(tone(1, 'Error')).toHaveAttribute('data-tone', 'error')
    expect(tone(2, 'Off')).toHaveAttribute('data-tone', 'idle')
  })

  it('folds a long list and opens it on request', async () => {
    renderCards([part('atlas_kb_list', stored('atlas_kb_list', { result: bases(8) }))])
    expect(screen.getAllByRole('listitem')).toHaveLength(5)

    await userEvent.click(screen.getByRole('button', { name: 'Show all 8' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(8)

    await userEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(5)
  })

  it('translates the card, with the plural form the count takes', async () => {
    await i18n.changeLanguage('ru-RU')
    const view = renderCards([part('atlas_kb_list', stored('atlas_kb_list', { result: bases(3) }))])

    expect(screen.getByText('Atlas · 3 базы')).toBeInTheDocument()
    expect(screen.getByText('Отключено')).toBeInTheDocument()
    view.unmount()
  })

  it('capitalizes a version that stands as a row title, not one inside a line of facts', async () => {
    await i18n.changeLanguage('ru-RU')
    const view = renderCards([
      part('forge_versions_list', stored('forge_versions_list', { versions: [{ number: 12 }] })),
      part('forge_agents_list', stored('forge_agents_list', { agents: [{ name: 'Первая линия', active_version: 12 }] }))
    ])

    const [versionRow, agentRow] = screen.getAllByRole('listitem')
    expect(versionRow).toHaveTextContent('Версия 12')
    expect(agentRow).toHaveTextContent('версия 12')
    view.unmount()
  })

  it('tells two statistics answers apart by what each is sliced by', async () => {
    await i18n.changeLanguage('ru-RU')
    const channel = { name: 'conversation.channel', role: 'dimension' }
    const count = { name: 'conversation.count', role: 'measure', unit: 'count' }
    const view = renderCards([
      part('prism_query', stored('prism_query', { columns: [count], rows: [[1284]] }), 'totals'),
      part('prism_query', stored('prism_query', { columns: [channel, count], rows: [['phone', 842]] }), 'sliced')
    ])

    expect(screen.getByRole('region', { name: 'Итоги за период' })).toHaveTextContent('1 284')
    expect(screen.getByRole('region', { name: 'По срезу: Conversation channel' })).toHaveTextContent('842')
    view.unmount()
  })

  it('opens a product address as its mini app and any other link outside', async () => {
    renderCards([
      part(
        'atlas_ask',
        stored('atlas_ask', { answer: 'Да [1].', sources: [{ title: 'Регламент', uri: 'https://example.com/r' }] })
      )
    ])

    await userEvent.click(within(screen.getByRole('listitem')).getByRole('link', { name: 'Регламент' }))
    expect(openExternalUrl).toHaveBeenLastCalledWith('https://example.com/r')

    await userEvent.click(screen.getByRole('link', { name: 'Open in Atlas' }))
    expect(openDialogistProductUrl).toHaveBeenLastCalledWith('https://atlas.example.com')
    expect(openExternalUrl).toHaveBeenCalledTimes(1)
  })

  it('gives a tool of another server no card, whatever it is called', () => {
    renderCards([part('atlas_kb_list', { serverId: 'other', ...stored('atlas_kb_list', { result: bases(1) }) })])
    expect(screen.queryByTestId('dialogist-card')).not.toBeInTheDocument()
  })

  it('builds the card from the answer when none was stored', () => {
    // The assistant chat stores the whole MCP result with the server in its metadata.
    renderCards([
      part('whoami', {
        output: {
          content: [{ type: 'text', text: JSON.stringify({ user: { name: 'Анна' }, org: { name: 'Ромашка' } }) }],
          metadata: { type: 'mcp', name: 'whoami', serverId: SERVER, serverName: '@cherry/dialogist' }
        }
      })
    ])
    expect(screen.getByRole('region', { name: 'Connection' })).toHaveTextContent('Ромашка')
  })

  it('reads an oversized answer on demand when no card was stored', () => {
    getResult.mockImplementation((ref) => ({
      output: ref ? { items: [{ uri: 'Сайт', status: 'ready' }] } : undefined,
      isLoading: false
    }))
    renderCards([
      part('atlas_sources_list', {
        output: { $deferredToolResult: { topicId: 'agent-session:s', messageId: 'message-1', toolCallId: 'c' } }
      })
    ])
    expect(screen.getByRole('region', { name: 'Sources' })).toHaveTextContent('Сайт')
  })

  it('says what failed in words, leaving the exact text to the tool block', () => {
    renderCards([
      part('forge_agents_list', {
        state: 'output-error',
        errorText: `forge answered 403: forbidden for ${ID}`
      })
    ])
    const card = screen.getByRole('region', { name: 'No access to Forge' })
    expect(card).toHaveTextContent("organization's administrator")
    expect(card).not.toHaveTextContent(ID)
  })

  it('shows a running call while the turn runs, and nothing once it is over', () => {
    const running = part('polygon_runs_list', { state: 'input-available' })
    const { unmount } = renderCards([running], true)
    expect(screen.getByRole('region', { name: 'Runs' })).toHaveAttribute('aria-busy', 'true')
    unmount()

    renderCards([running], false)
    expect(screen.queryByTestId('dialogist-card')).not.toBeInTheDocument()
  })

  it('draws nothing while a call waits for approval', () => {
    renderCards([part('forge_agent_create', { state: 'approval-requested' })], true)
    expect(screen.queryByTestId('dialogist-card')).not.toBeInTheDocument()
  })

  it('ignores a stored card it cannot read and falls back to the answer', () => {
    renderCards([part('atlas_kb_list', { output: bases(1), card: { v: 2, shape: 'unknown' } })])
    expect(screen.getByRole('region', { name: 'Knowledge bases' })).toHaveTextContent('База 1')
  })
})
