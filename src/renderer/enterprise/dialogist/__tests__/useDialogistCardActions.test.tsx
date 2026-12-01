import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DialogistCards } from '@renderer/components/chat/messages/tools/mcp/dialogist/DialogistCards'
import i18n from '@renderer/i18n/resolver'
import { type ComposerRequest, composerRequestService } from '@renderer/services/ComposerRequestService'
import { buildDialogistCard, DIALOGIST_CARD_KEY } from '@shared/ai/dialogist'
import type { CherryMessagePart } from '@shared/data/types/message'

import { useDialogistCardActions } from '../useDialogistCardActions'

// Every name and id is invented; the part layout is the one the agent runtime stores.
const SERVER = 'server-dialogist'
const TOPIC = 'agent-session:s1'

const { addFiles, connectAgents } = vi.hoisted(() => ({ addFiles: vi.fn(), connectAgents: vi.fn() }))
vi.mock('@renderer/enterprise/atlas/ChatKnowledgeUpload', () => ({ addPickedFilesToKnowledgeBase: addFiles }))
vi.mock('@renderer/enterprise/atlas/knowledgeBasePopups', () => ({ showAtlasAgentsDialog: connectAgents }))
vi.mock('@renderer/components/chat/messages/MessageListProvider', () => ({
  useOptionalMessageListUi: () => ({ isDialogistServer: (id: string) => id === SERVER }),
  // The actions of the session's own message list, as its page provides them.
  useOptionalMessageListActions: () => ({ runDialogistCardAction: useDialogistCardActions('s1') }),
  useOptionalMessageListTopicId: () => TOPIC,
  useMessageRenderConfig: () => ({})
}))
vi.mock('@renderer/hooks/useToolResult', () => ({ useToolResult: () => ({ output: undefined, isLoading: false }) }))
vi.unmock('@cherrystudio/ui')

const requestMock = vi.mocked(window.api.ipcApi.request)

/** A call as saved with its message: with the card built then, or with the answer to build it from. */
function part(tool: string, input: Record<string, unknown>, answer: unknown, card?: unknown): CherryMessagePart {
  return {
    type: 'dynamic-tool',
    toolName: `mcp__x__${tool}`,
    toolCallId: tool,
    state: 'output-available',
    input,
    providerExecuted: true,
    callProviderMetadata: {
      cherry: { transport: 'pi-agent', tool: { type: 'mcp', name: tool, serverId: SERVER, serverName: 'dialogist' } }
    },
    output: JSON.stringify(answer),
    ...(card !== undefined && { resultProviderMetadata: { cherry: { [DIALOGIST_CARD_KEY]: card } } })
  } as unknown as CherryMessagePart
}

const base = { id: 'kb-1', name: 'Каталог мастерской', active: true, chunk_count: 214 }
const agent = { id: 'booking', name: 'Приём заказов', active_version: 7 }

let taken: ComposerRequest[]
let closeComposer: (() => void) | undefined

const openComposer = () =>
  act(() => {
    closeComposer = composerRequestService.register(null, TOPIC, (request) => {
      taken.push(request)
      return true
    })
  })

const show = (...parts: CherryMessagePart[]) =>
  render(<DialogistCards messageId="m1" entries={parts.map((value, index) => ({ part: value, index }))} />)

const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))

beforeEach(async () => {
  taken = []
  requestMock.mockReset()
  await i18n.changeLanguage('ru-RU')
})
afterEach(() => {
  act(() => closeComposer?.())
  closeComposer = undefined
  vi.clearAllMocks()
})

describe('actions of Dialogist cards', () => {
  it('offers nothing where the session has no input field', () => {
    show(part('atlas_kb_get', { kb: 'kb-1' }, base))
    expect(screen.queryByRole('button', { name: 'Спросить по базе' })).not.toBeInTheDocument()

    openComposer()
    expect(screen.getByRole('button', { name: 'Спросить по базе' })).toBeInTheDocument()

    act(() => closeComposer?.())
    expect(screen.queryByRole('button', { name: 'Спросить по базе' })).not.toBeInTheDocument()
  })

  it('starts a question to a base as its mention, without calling anything', async () => {
    openComposer()
    show(part('atlas_kb_get', { kb: 'kb-1' }, base))

    await press('Спросить по базе')

    expect(taken).toEqual([
      {
        text: '@knowledge_base:Каталог мастерской ',
        chip: expect.objectContaining({ id: 'dialogist:knowledge_base:kb-1', textOffset: 0 })
      }
    ])
    expect(requestMock).not.toHaveBeenCalled()
  })

  it('writes the requests about an agent, naming it by its mention', async () => {
    openComposer()
    show(part('forge_agent_get', { agent: 'booking' }, agent))

    for (const name of ['Протестировать', 'Версии', 'Что изменилось']) await press(name)

    expect(taken.map(({ text }) => text)).toEqual([
      '@agent:Приём заказов проведи тестовый диалог',
      '@agent:Приём заказов покажи версии',
      '@agent:Приём заказов что изменилось в последней версии?'
    ])
    expect(taken.every(({ chip }) => chip?.id === 'dialogist:agent:booking' && chip.textOffset === 0)).toBe(true)
  })

  it('mentions the agent of a card an earlier version saved without its page', async () => {
    openComposer()
    const { path, ...saved } = buildDialogistCard('forge_agent_get', agent)!
    expect(path).toBeDefined()
    show(part('forge_agent_get', { agent: 'booking' }, 'cut off', saved))

    await press('Версии')

    expect(taken[0].chip?.id).toBe('dialogist:agent:booking')
  })

  it('opens the knowledge page windows for the base instead of writing a request', async () => {
    openComposer()
    show(part('atlas_kb_get', { kb: 'kb-1' }, base))

    await press('Добавить файл')
    await press('Подключить к агенту')

    expect(addFiles).toHaveBeenCalledWith('s1', { id: 'kb-1', name: 'Каталог мастерской' })
    expect(connectAgents).toHaveBeenCalledWith({ id: 'kb-1', name: 'Каталог мастерской' })
    expect(taken).toEqual([])
  })

  it('leaves out the windows when nothing says which base the card is about', () => {
    openComposer()
    const { path, ...saved } = buildDialogistCard('atlas_kb_get', base)!
    expect(path).toBeDefined()
    show(part('atlas_kb_get', {}, 'cut off', saved))

    expect(screen.getByRole('button', { name: 'Спросить по базе' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Добавить файл' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Подключить к агенту' })).not.toBeInTheDocument()
  })

  const sources = {
    items: [
      { uri: 'https://example.com/catalog', status: 'ready', chunk_count: 40 },
      { uri: 'Инструкция.pdf', status: 'error', error_message: 'Файл не разобран' }
    ]
  }

  it('asks to reindex the source of the row, in the base called by its name', async () => {
    requestMock.mockResolvedValue({ ok: true, data: { status: 'ok', entities: [{ id: 'kb-1', name: base.name }] } })
    openComposer()
    show(part('atlas_sources_list', { kb: 'kb-1' }, sources))

    await press('Переиндексировать «Инструкция.pdf»')

    expect(taken[0].text).toBe('Переиндексируй источник «Инструкция.pdf» в базе @knowledge_base:Каталог мастерской')
    expect(taken[0].chip?.id).toBe('dialogist:knowledge_base:kb-1')
    expect(taken[0].text.slice(taken[0].chip!.textOffset)).toBe('@knowledge_base:Каталог мастерской')
  })

  it('still names the source when the base cannot be named, and never shows an id', async () => {
    requestMock.mockResolvedValue({ ok: true, data: { status: 'unauthorized', entities: [] } })
    openComposer()
    show(part('atlas_sources_list', { kb: 'kb-1' }, sources))

    await press('Переиндексировать «example.com/catalog»')

    expect(taken).toEqual([{ text: 'Переиндексируй источник «example.com/catalog»' }])
  })

  it('tells a journal conversation by its robot and start', async () => {
    openComposer()
    const conversation = {
      conversation: { conv: 'c-1', status: 'ended', robot: 'rb-1', started_at: '2026-03-04T10:20:00Z' }
    }
    const card = buildDialogistCard('prism_conversation_get', conversation, undefined, {
      names: {},
      values: { 'conversation.robot': { 'rb-1': { ru: 'Учебный диспетчер', en: 'Training dispatcher' } } }
    })
    show(part('prism_conversation_get', { conversation: 'c-1' }, 'cut off', card))

    await press('Разобрать')

    expect(taken[0].text).toContain('Разбери этот диалог из журнала Prism (Робот: Учебный диспетчер, Начало: ')
    expect(taken[0].text).not.toContain('c-1')
    expect(taken[0].chip).toBeUndefined()
  })

  it('asks for the report of a run and for its repeat by the run name', async () => {
    openComposer()
    // A name with a line break must not split the request into lines of its own.
    const run = { run: { id: 'r-1', name: 'Проверка\nприветствия', status: 'done' }, dialogs: [{ verdict: 'pass' }] }
    show(part('polygon_run_get', { id: 'r-1' }, run))

    const card = screen.getByRole('region', { name: 'Прогон' })
    await userEvent.click(within(card).getByRole('button', { name: 'Отчёт прогона' }))
    await userEvent.click(within(card).getByRole('button', { name: 'Повторить' }))

    expect(taken).toEqual([
      { text: 'Покажи отчёт прогона «Проверка приветствия»' },
      { text: 'Повтори прогон «Проверка приветствия»' }
    ])
  })

  it('adds no action to cards the table does not name, such as calls going on now', () => {
    openComposer()
    show(
      part('atlas_kb_list', {}, { result: [base] }),
      part('secondchain_calls_live', {}, { calls: [{ session_id: 's-9', caller: '100', callee: '200' }] })
    )

    expect(screen.getAllByTestId('dialogist-card')).toHaveLength(2)
    expect(screen.queryAllByRole('button')).toEqual([])
  })
})
