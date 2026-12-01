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
const openDialogistProductUrl = vi.fn((url: string) => /^https:\/\/(atlas|forge)\./.test(url))
const getResult = vi.fn()
/** The product addresses provisioning gave for the organization signed in now. */
const products: Record<string, string> = {}

vi.mock('@renderer/components/chat/messages/MessageListProvider', () => ({
  useOptionalMessageListUi: () => ({
    isDialogistServer: (serverId: string) => serverId === SERVER,
    getDialogistProductUrl: (product: string) => products[product]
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

function renderCards(parts: CherryMessagePart[]) {
  return render(
    <DialogistCards messageId="message-1" entries={parts.map((value, index) => ({ part: value, index }))} />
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
  Object.assign(products, { atlas: 'https://atlas.example.com', forge: 'https://forge.example.com' })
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

  it('keeps answer sources as numbered links and opens the cited base from the header', async () => {
    renderCards([
      part(
        'atlas_ask',
        stored('atlas_ask', {
          answer: 'Да [1].',
          sources: [{ knowledge_base_id: 'base-1', title: 'Регламент', uri: 'https://example.com/r' }]
        })
      )
    ])

    await userEvent.click(within(screen.getByRole('listitem')).getByRole('link', { name: 'Регламент' }))
    expect(openExternalUrl).toHaveBeenLastCalledWith('https://example.com/r')

    await userEvent.click(screen.getByRole('link', { name: 'Open in Atlas' }))
    expect(openDialogistProductUrl).toHaveBeenLastCalledWith('https://atlas.example.com/kb/base-1')
    expect(openExternalUrl).toHaveBeenCalledTimes(1)
  })

  it('opens each entry by the arrow beside it, with the name as plain text', async () => {
    renderCards([
      part('forge_agents_list', stored('forge_agents_list', { agents: [{ id: 'sales', name: 'Первая линия' }] }))
    ])
    const row = screen.getByRole('listitem')

    expect(within(row).getAllByRole('link')).toHaveLength(1)
    await userEvent.click(within(row).getByRole('link', { name: 'Open “Первая линия” in Forge' }))
    expect(openDialogistProductUrl).toHaveBeenLastCalledWith('https://forge.example.com/agents/sales')

    await userEvent.click(screen.getByRole('link', { name: 'Open in Forge' }))
    expect(openDialogistProductUrl).toHaveBeenLastCalledWith('https://forge.example.com/agents')
  })

  it('resolves the stored page against the organization signed in now', async () => {
    products.forge = 'https://other.example.org/forge'
    renderCards([part('forge_agent_get', stored('forge_agent_get', { id: 'sales', name: 'А' }))])

    await userEvent.click(screen.getByRole('link', { name: 'Open in Forge' }))
    expect(openDialogistProductUrl).toHaveBeenLastCalledWith('https://other.example.org/forge/agents/sales')
  })

  it('labels a web address as the entry itself, not as a page of the product', async () => {
    renderCards([
      part(
        'atlas_sources_list',
        stored('atlas_sources_list', { items: [{ uri: 'https://example.com/faq', status: 'ready' }] }, { kb: 'b1' })
      )
    ])

    const link = within(screen.getByRole('listitem')).getByRole('link', { name: 'Open “example.com/faq”' })
    await userEvent.click(link)
    expect(openExternalUrl).toHaveBeenLastCalledWith('https://example.com/faq')
  })

  it('sends a message saved without pages to the product itself', async () => {
    const card = {
      v: 1,
      product: 'forge',
      view: 'agents',
      blocks: [{ type: 'rows', rows: [{ title: { kind: 'text', text: 'Старая запись' } }] }]
    }
    renderCards([part('forge_agents_list', { output: 'cut off', card })])

    expect(within(screen.getByRole('listitem')).queryByRole('link')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Open in Forge' }))
    expect(openDialogistProductUrl).toHaveBeenLastCalledWith('https://forge.example.com')
  })

  it('shows what a call created, marked as new', () => {
    renderCards([part('forge_agent_create', stored('forge_agent_create', { id: 'sales', name: 'Продажи' }))])

    expect(screen.getByRole('region', { name: 'Agent' })).toHaveTextContent('Forge · Created · Продажи')
    expect(screen.getByRole('link', { name: 'Open in Forge' })).toHaveAttribute(
      'href',
      'https://forge.example.com/agents/sales'
    )
  })

  const saved = (view: string, blocks: unknown[]) => ({ v: 1, product: 'prism', view, blocks })

  it.each([
    ['a failed call', part('forge_agents_list', { state: 'output-error', errorText: 'forge answered 403: forbidden' })],
    [
      'an answer that is an MCP error',
      part('atlas_kb_list', { output: { content: [{ type: 'text', text: 'atlas answered 503' }], isError: true } })
    ],
    ['a running call', part('polygon_runs_list', { state: 'input-available' })],
    ['a call waiting for approval', part('forge_agent_create', { state: 'approval-requested' })],
    ['an empty answer', part('atlas_kb_list', { output: [] })],
    [
      'a saved card of the removed neutral view',
      part('prism_catalog', {
        output: { entities: [{ name: 'conversation' }] },
        card: saved('result', [{ type: 'rows', rows: [{ title: { kind: 'text', text: 'conversation' } }] }])
      })
    ],
    [
      'a saved empty statistics card',
      part('prism_query', {
        output: { columns: [{ name: 'conversation.count', role: 'measure' }], rows: [] },
        card: saved('statistics', [{ type: 'message', message: 'empty' }])
      })
    ],
    [
      'a saved test conversation card, though it still fits the card shape',
      part('forge_session_turn', {
        output: { reply: 'Здравствуйте!' },
        card: saved('statistics', [{ type: 'fields', items: [] }])
      })
    ],
    [
      'a saved connection card',
      part('whoami', {
        output: { user: { name: 'Анна' } },
        card: saved('statistics', [
          { type: 'fields', items: [{ label: { text: 'user' }, value: { kind: 'text', text: 'Анна' } }] }
        ])
      })
    ]
  ])('draws nothing for %s', (_name, value) => {
    renderCards([value])
    expect(screen.queryByTestId('dialogist-card')).not.toBeInTheDocument()
  })

  it('gives a tool of another server no card, whatever it is called', () => {
    renderCards([part('atlas_kb_list', { serverId: 'other', ...stored('atlas_kb_list', { result: bases(1) }) })])
    expect(screen.queryByTestId('dialogist-card')).not.toBeInTheDocument()
  })

  it('builds the card from the answer when none was stored', () => {
    // The assistant chat stores the whole MCP result with the server in its metadata.
    renderCards([
      part('atlas_kb_list', {
        output: {
          content: [{ type: 'text', text: JSON.stringify(bases(1)) }],
          metadata: { type: 'mcp', name: 'atlas_kb_list', serverId: SERVER, serverName: '@cherry/dialogist' }
        }
      })
    ])
    expect(screen.getByRole('region', { name: 'Knowledge bases' })).toHaveTextContent('База 1')
  })

  it('reads an oversized answer on demand when no card was stored, but not for a tool without a card', () => {
    getResult.mockImplementation((ref) => ({
      output: ref ? { items: [{ uri: 'Сайт', status: 'ready' }] } : undefined,
      isLoading: false
    }))
    const deferred = {
      output: { $deferredToolResult: { topicId: 'agent-session:s', messageId: 'message-1', toolCallId: 'c' } }
    }
    renderCards([part('atlas_sources_list', deferred)])
    expect(screen.getByRole('region', { name: 'Sources' })).toHaveTextContent('Сайт')

    getResult.mockClear()
    renderCards([part('atlas_chunks_list', deferred)])
    expect(getResult.mock.calls.every(([ref]) => ref === undefined)).toBe(true)
  })

  it('ignores a stored card it cannot read and falls back to the answer', () => {
    renderCards([part('atlas_kb_list', { output: bases(1), card: { v: 2, shape: 'unknown' } })])
    expect(screen.getByRole('region', { name: 'Knowledge bases' })).toHaveTextContent('База 1')
  })
})
