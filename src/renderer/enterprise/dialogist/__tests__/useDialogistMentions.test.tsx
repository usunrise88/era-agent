import { MockUseDataApiUtils } from '@test-mocks/renderer/useDataApi'
import { renderHook } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { serializeComposerDocument } from '@renderer/components/composer/composerDraft'
import { ComposerTokenNode } from '@renderer/components/composer/ComposerTokenNode'
import { createComposerSuggestionExtension } from '@renderer/components/composer/quickPanel'
import type { ComposerSuggestionItem } from '@renderer/components/composer/quickPanel'
import { useAgentResourceMentionSource } from '@renderer/components/composer/variants/agent/useAgentResourceMentionSource'
import i18n from '@renderer/i18n/resolver'
import type { DialogistEntityList } from '@shared/ai/dialogist'
import type * as BrandModule from '@shared/utils/brand'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

import { useDialogistMentions } from '../useDialogistMentions'

const { request, brand } = vi.hoisted(() => ({ request: vi.fn(), brand: { dialogistAuth: true } }))

vi.mock('@renderer/ipc', () => ({ ipcApi: { request } }))
vi.mock('@shared/utils/brand', async (importOriginal) => {
  const actual = await importOriginal<typeof BrandModule>()
  return {
    ...actual,
    getActiveBrand: () => ({ ...actual.getActiveBrand(), features: { dialogistAuth: brand.dialogistAuth } })
  }
})

const TWIN_A = '0197a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b'
const TWIN_B = '0197a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5c'
const OTHER = '0197a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5d'

const robots: DialogistEntityList = {
  status: 'ok',
  entities: [
    { id: TWIN_A, name: 'Тестовый для склада', code: 'warehouse', createdAt: '2026-11-01T10:00:00Z' },
    { id: TWIN_B, name: 'Тестовый для склада', code: 'warehouse', createdAt: '2026-11-01T10:00:00Z' },
    { id: OTHER, name: 'Напоминания', code: 'remind', state: 'disabled' }
  ]
}

const editors: Editor[] = []

function createEditor(extensions: Parameters<typeof createComposerSuggestionExtension>[0] = []) {
  const editor = new Editor({
    extensions: [StarterKit, ComposerTokenNode, createComposerSuggestionExtension(extensions)]
  })
  editors.push(editor)
  return editor
}

function renderMentions(agentMcpIds: string[] = ['mcp-dialogist']) {
  const { result } = renderHook(() => useDialogistMentions(agentMcpIds))
  return result.current!
}

const pick = (editor: Editor, item: ComposerSuggestionItem) =>
  item.command({ editor, range: { from: 1, to: 1 }, item, query: '' })
const shown = (items: ComposerSuggestionItem[]) => items.map((item) => `${item.label} ${item.description}`)

describe('useDialogistMentions', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en-US')
    brand.dialogistAuth = true
    request.mockReset()
    request.mockResolvedValue(robots)
    MockUseDataApiUtils.resetMocks()
    MockUseDataApiUtils.mockQueryResult('/mcp-servers', {
      data: {
        items: [{ id: 'mcp-dialogist', name: BuiltinMcpServerNames.dialogist, installSource: 'builtin' }],
        total: 1,
        page: 1
      } as never
    })
  })

  afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()))

  it('offers the types first and writes the picked one with its colon', () => {
    const provider = renderMentions()
    const items = provider.getTypeItems('')

    expect(items.map((item) => item.label)).toEqual(['@knowledge_base:', '@robot:', '@agent:', '@instrument:'])
    expect(provider.getTypeItems('rob').map((item) => item.label)).toEqual(['@robot:'])
    expect(provider.getTypeItems('know').map((item) => item.label)).toEqual(['@knowledge_base:'])
    expect(provider.getTypeItems('base').map((item) => item.label)).toEqual(['@knowledge_base:'])
    expect(provider.getTypeItems('readme.md')).toEqual([])
    // A letter inside a type name is a file search, not a type.
    expect(provider.getTypeItems('ot')).toEqual([])
    expect(provider.getTypedItems('rob')).toBeNull()

    const editor = createEditor()
    pick(editor, items[1])
    expect(editor.getText()).toBe('@robot:')
  })

  it('puts a whole chip carrying a hidden id where a name with spaces is picked', async () => {
    const provider = renderMentions()
    const items = await provider.getTypedItems('robot:напом')!
    const editor = createEditor()
    editor.commands.insertContent('Проверь ')
    pick(editor, items[0])

    const draft = serializeComposerDocument(editor)
    expect(draft.text).toBe('Проверь @robot:Напоминания ')
    expect(draft.tokens).toEqual([
      expect.objectContaining({ id: `dialogist:robot:${OTHER}`, kind: 'reference', label: '@robot:Напоминания' })
    ])

    // The chip deletes as one piece.
    editor.commands.setNodeSelection(9)
    editor.commands.deleteSelection()
    expect(serializeComposerDocument(editor).tokens).toEqual([])
    expect(editor.getText()).toBe('Проверь  ')
  })

  it('tells namesakes apart without showing an id', async () => {
    const provider = renderMentions()
    const items = await provider.getTypedItems('robot:')!
    const rows = shown(items)

    expect(new Set(rows).size).toBe(3)
    expect(rows.join()).not.toMatch(/0197a1b2/)
    const editor = createEditor()
    items.forEach((item) => pick(editor, item))
    for (const token of serializeComposerDocument(editor).tokens) {
      expect(`${token.label} ${token.description}`).not.toMatch(/0197a1b2/)
    }
  })

  it.each([
    [{ status: 'unauthorized', entities: [] }, 'Sign-in required'],
    [{ status: 'forbidden', entities: [] }, 'No access'],
    [{ status: 'unavailable', entities: [] }, 'The Dialogist server is off'],
    [{ status: 'error', entities: [] }, 'The list did not load'],
    [{ status: 'ok', entities: [] }, 'Nothing here yet']
  ] as const)('explains %o in one row that cannot be picked', async (list, label) => {
    request.mockResolvedValue(list)

    const items = await renderMentions().getTypedItems('knowledge_base:')!

    expect(items).toEqual([expect.objectContaining({ label, disabled: true })])
  })

  it('treats a failed request as a list that did not load', async () => {
    request.mockRejectedValue(new Error('ipc'))

    const items = await renderMentions().getTypedItems('agent:')!

    expect(items).toEqual([expect.objectContaining({ label: 'The list did not load', disabled: true })])
  })

  it('leaves the menu of an agent without the Dialogist server alone until a type is reached for', async () => {
    const provider = renderMentions([])

    expect(provider.getTypeItems('')).toEqual([])
    expect(provider.getTypeItems('rob')).toEqual([expect.objectContaining({ disabled: true })])
    expect(await provider.getTypedItems('robot:')!).toEqual([expect.objectContaining({ disabled: true })])
    expect(request).not.toHaveBeenCalled()
  })

  it('is absent for a brand without Dialogist', () => {
    brand.dialogistAuth = false

    expect(renderMentions()).toBeUndefined()
  })

  it('lets a typed query run over spaces only while it still leads to a name', async () => {
    let provider!: ReturnType<typeof renderMentions>
    const { result } = renderHook(() => {
      provider = useDialogistMentions(['mcp-dialogist'])!
      return useAgentResourceMentionSource({
        accessiblePaths: [],
        files: [],
        setFiles: vi.fn(),
        enabled: true,
        dialogist: provider
      })
    })
    await provider.getTypedItems('robot:')
    const queries: string[] = []
    const [source] = result.current
    const editor = createEditor([
      { ...source, items: (options) => (queries.push(options.query), source.items(options)) }
    ])
    const isSuggesting = () => editor.view.dom.querySelector('[data-decoration-id]') !== null

    editor.commands.insertContent('Спроси @robot:Тестовый для ск')
    await vi.waitFor(() => expect(queries).toContain('robot:Тестовый для ск'))
    expect(isSuggesting()).toBe(true)

    editor.commands.insertContent('лада и напиши отчёт')
    expect(isSuggesting()).toBe(false)

    // A file query still ends at the first space.
    editor.commands.setContent('<p></p>')
    editor.commands.insertContent('@readme please')
    expect(isSuggesting()).toBe(false)
  })
})
