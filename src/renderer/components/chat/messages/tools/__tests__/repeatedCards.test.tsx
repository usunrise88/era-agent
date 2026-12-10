import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from 'i18next'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { invalidateCachedMessageUiStates } from '@renderer/services/messageUiStateCache'
import { buildDialogistCard, DIALOGIST_CARD_KEY } from '@shared/ai/dialogist'
import type { CherryMessagePart } from '@shared/data/types/message'

import { MessagePartsScopeProvider } from '../../blocks/MessagePartsContext'
import MessagePartsRenderer from '../../blocks/MessagePartsRenderer'
import { MessageListProvider } from '../../MessageListProvider'
import { defaultMessageRenderConfig, type MessageListItem, type MessageListProviderValue } from '../../types'

const request = vi.fn()
vi.mock('@renderer/ipc', () => ({
  ipcApi: { request: (...args: unknown[]) => request(...args), on: () => () => {} },
  useIpcOn: () => {}
}))
vi.unmock('@cherrystudio/ui')

// Invented answers in the part layout the pi-durable runtime stores.
const SERVER = 'server-dialogist'

const tool = (name: string, serverId: string, serverName: string) => ({
  transport: 'pi-agent',
  tool: { type: 'mcp', name, serverId, serverName }
})

interface CallOptions {
  args?: Record<string, unknown>
  /** The codemode call whose script made this one. */
  script?: string
  /** `false` is an answer from before cards were stored: the renderer builds one from it. */
  stored?: boolean
  output?: unknown
}

function dialogist(callId: string, name: string, payload: unknown, options: CallOptions = {}): CherryMessagePart {
  const { args = {}, script, stored = true, output = JSON.stringify(payload) } = options
  const cherry = tool(name, SERVER, '@cherry/dialogist')
  return {
    type: 'dynamic-tool',
    toolName: `mcp__dialogist__${name}`,
    toolCallId: callId,
    state: 'output-available',
    input: args,
    output,
    providerExecuted: true,
    callProviderMetadata: { cherry, ...(script && { pi: { parentToolCallId: script, nested: true } }) },
    resultProviderMetadata: {
      cherry: { ...cherry, ...(stored && { [DIALOGIST_CARD_KEY]: buildDialogistCard(name, payload, args) }) }
    }
  } as unknown as CherryMessagePart
}

const agents = (count: number) => ({
  agents: Array.from({ length: count }, (_, index) => ({ name: `Пример ${index + 1}`, active_version: 1 }))
})
const list = (callId: string, count = 34, options?: CallOptions) =>
  dialogist(callId, 'forge_agents_list', agents(count), options)

function cherryCall(callId: string, name: string, serverId: string, input: unknown, output: string): CherryMessagePart {
  const metadata = { type: 'mcp', name, serverId, serverName: serverId }
  return {
    type: 'dynamic-tool',
    toolName: `mcp__${serverId}__${name}`,
    toolCallId: callId,
    state: 'output-available',
    input,
    providerExecuted: true,
    callProviderMetadata: { cherry: { transport: 'pi-agent', tool: metadata } },
    output: { content: output, metadata }
  } as unknown as CherryMessagePart
}

const text = (value: string): CherryMessagePart => ({ type: 'text', text: value })

interface Row {
  id: string
  role: 'user' | 'assistant'
  parts: CherryMessagePart[]
  parentId?: string
}
const user = (id: string): Row => ({ id, role: 'user', parts: [text('Покажи агентов')] })
const reply = (id: string, parts: CherryMessagePart[], parentId?: string): Row => ({
  id,
  role: 'assistant',
  parts,
  parentId
})

function conversation(rows: Row[], mounted = rows.map((row) => row.id)) {
  const messages: MessageListItem[] = rows.map(({ id, role, parentId }) => ({
    id,
    role,
    parentId,
    topicId: 'agent-session:s',
    createdAt: '2026-01-01T00:00:00Z',
    status: 'success'
  }))
  const parts = Object.fromEntries(rows.map((row) => [row.id, row.parts]))
  const value: MessageListProviderValue = {
    state: {
      topic: { id: 'agent-session:s', name: 'Chat' } as MessageListProviderValue['state']['topic'],
      messages,
      partsByMessageId: parts,
      messageNavigation: 'none',
      estimateSize: 400,
      overscan: 0,
      loadOlderDelayMs: 0,
      loadingResetDelayMs: 0,
      renderConfig: defaultMessageRenderConfig,
      isDialogistServer: (serverId) => serverId === SERVER
    },
    actions: {},
    meta: { selectionLayer: false }
  }
  return (
    <MessageListProvider value={value}>
      {messages
        .filter((message) => mounted.includes(message.id))
        .map((message) => (
          <div key={message.id} data-testid={message.id}>
            <MessagePartsScopeProvider messageId={message.id} parts={parts[message.id]}>
              <MessagePartsRenderer message={message} />
            </MessagePartsScopeProvider>
          </div>
        ))}
    </MessageListProvider>
  )
}

const inRow = (id: string) => within(screen.getByTestId(id))
const cards = (id: string) => inRow(id).queryAllByTestId('dialogist-card')

beforeAll(async () => {
  await i18n.changeLanguage('en-US')
})
afterEach(() => {
  vi.clearAllMocks()
  invalidateCachedMessageUiStates(['q', 'a', 'a2', 'q2', 'b'])
})

describe('a result card repeated within a turn', () => {
  it('is drawn once, and the repeated call stays in the tool history', async () => {
    render(
      conversation([user('q'), reply('a', [list('first'), list('second', 34, { args: { page: 1 } }), text('Готово')])])
    )

    expect(cards('a')).toHaveLength(1)
    await userEvent.click(inRow('a').getByTestId('completed-process-trigger'))
    await userEvent.click(inRow('a').getByRole('button', { name: /View related content/ }))
    expect(inRow('a').getAllByText('Dialogist : forge_agents_list')).toHaveLength(2)
  })

  it('is drawn again as soon as anything on it differs', () => {
    render(conversation([user('q'), reply('a', [list('first'), list('second', 35), text('Готово')])]))

    expect(cards('a')).toHaveLength(2)
  })

  it('is found across the assistant messages of one turn', () => {
    render(conversation([user('q'), reply('a', [list('first')]), reply('a2', [list('second'), text('Готово')])]))

    expect(cards('a')).toHaveLength(1)
    expect(cards('a2')).toHaveLength(0)
  })

  it('counts anew after the next user message', () => {
    render(conversation([user('q'), reply('a', [list('first')]), user('q2'), reply('b', [list('second')])]))

    expect(cards('a')).toHaveLength(1)
    expect(cards('b')).toHaveLength(1)
  })

  it('counts anew in each alternative answer to the same message', () => {
    render(conversation([user('q'), reply('a', [list('first')], 'q'), reply('a2', [list('second')], 'q')]))

    expect(cards('a')).toHaveLength(1)
    expect(cards('a2')).toHaveLength(1)
  })

  it('is found among the calls a codemode script made', () => {
    const parts = [
      list('first'),
      list('script/c1', 34, { script: 'script' }),
      list('script/c2', 35, { script: 'script' })
    ]
    render(conversation([user('q'), reply('a', [...parts, text('Готово')])]))

    expect(cards('a')).toHaveLength(2)
  })

  it('is decided by the conversation, not by which messages happen to be mounted', () => {
    const rows = [user('q'), reply('a', [list('first')]), reply('a2', [list('second'), text('Готово')])]
    render(conversation(rows, ['a2']))

    expect(cards('a2')).toHaveLength(0)
  })

  it('stays hidden while the repeating call streams in and after it settles', () => {
    const pending = { ...list('second'), state: 'input-available', output: undefined } as CherryMessagePart
    const view = render(conversation([user('q'), reply('a', [list('first')])]))

    view.rerender(conversation([user('q'), reply('a', [list('first'), pending])]))
    expect(cards('a')).toHaveLength(1)
    view.rerender(conversation([user('q'), reply('a', [list('first'), list('second')])]))
    expect(cards('a')).toHaveLength(1)
  })

  it('is found in oversized answers that carry no stored card, once they load', async () => {
    const deferred = (callId: string) =>
      list(callId, 34, {
        stored: false,
        output: { $deferredToolResult: { topicId: 'agent-session:s', messageId: 'a', toolCallId: callId } }
      })
    request.mockResolvedValue({ status: 'ready', purpose: 'full', output: agents(34) })
    render(conversation([user('q'), reply('a', [deferred('large-1'), deferred('large-2'), text('Готово')])]))

    await waitFor(() => expect(cards('a')).toHaveLength(1))
  })

  it('covers the other result cards: navigation, sessions and reported files', async () => {
    const path = { path: '/settings/provider' }
    const navigate = (id: string) =>
      cherryCall(id, 'navigate', 'assistant', path, 'Navigate link created: /settings/provider')
    const read = (id: string) =>
      cherryCall(id, 'session_read', 'cherry-tools', {}, JSON.stringify({ source: 'agent', sessionId: 'other' }))
    const report = (id: string) =>
      cherryCall(id, 'report_artifacts', 'cherry-tools', { artifacts: [{ path: '/tmp/report.md' }] }, 'ok')

    render(
      conversation([
        user('q'),
        reply('a', [navigate('n1'), read('r1'), report('f1'), text('Первое')]),
        reply('a2', [navigate('n2'), read('r2'), report('f2'), text('Второе')])
      ])
    )

    const navigation = { name: /Model Provider/ }
    expect(inRow('a').getByRole('button', navigation)).toBeInTheDocument()
    expect(inRow('a2').queryByRole('button', navigation)).not.toBeInTheDocument()
    expect(inRow('a').getByTestId('session-result-cards')).not.toBeEmptyDOMElement()
    expect(inRow('a2').getByTestId('session-result-cards')).toBeEmptyDOMElement()
    expect(inRow('a').getByText('report.md')).toBeInTheDocument()
    expect(inRow('a2').queryByText('report.md')).not.toBeInTheDocument()
  })
})
