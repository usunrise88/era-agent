import { MockUseCacheUtils } from '@test-mocks/renderer/useCache'
import { act, renderHook } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createComposerDraftContent, serializeComposerDocument } from '@renderer/components/composer/composerDraft'
import { ComposerTokenNode } from '@renderer/components/composer/ComposerTokenNode'
import type { ComposerSerializedDraft } from '@renderer/components/composer/tokens'
import { useInputHistory } from '@renderer/components/composer/useInputHistory'
import {
  getAgentDraftCacheKey,
  readAgentDraftCache,
  writeAgentDraftCache
} from '@renderer/components/composer/variants/agent/agentDraftCache'
import { createEditableMessageDraft } from '@renderer/components/composer/variants/chat/messageEditingDraft'
import {
  buildComposerQueuedPayload,
  getComposerHistoryMentions,
  getComposerHistoryText
} from '@renderer/components/composer/variants/shared/composerQueuedPayload'
import { createComposerRichClipboardContentFromParts } from '@renderer/utils/message/composerClipboard'
import { getComposerTextFromParts } from '@renderer/utils/message/composerTokens'
import { describeDialogistMentions } from '@shared/ai/dialogist'

const ID = '0197a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b'
const label = '@instrument:Создание обращения в CRM'
const text = `Запусти ${label} для клиента`
const draft: ComposerSerializedDraft = {
  text,
  tokens: [
    {
      id: `dialogist:instrument:${ID}`,
      kind: 'reference',
      label,
      promptText: label,
      description: 'Instrument · create_case',
      index: 0,
      textOffset: text.indexOf(label)
    }
  ]
}

const send = (from: ComposerSerializedDraft) =>
  buildComposerQueuedPayload(from, { files: [], fileTokenId: () => '' })!.userMessageParts

/** What the composer holds after loading a draft, as it would be sent again. */
function reopen(from: ComposerSerializedDraft) {
  const editor = new Editor({
    extensions: [StarterKit, ComposerTokenNode],
    content: createComposerDraftContent(from)
  })
  const serialized = serializeComposerDocument(editor)
  editor.destroy()
  return serialized
}

const reachesModel = (from: ComposerSerializedDraft) => describeDialogistMentions(send(from)).includes(`"${ID}"`)

describe('a mention through the life of a message', () => {
  beforeEach(() => MockUseCacheUtils.resetMocks())

  it('stays a chip with its id in a cached draft', () => {
    const scope = { agentId: 'agent', workspaceKey: 'workspace' }
    const key = getAgentDraftCacheKey('session')
    writeAgentDraftCache(key, { ...draft, files: [], knowledgeBaseIds: [], ...scope })

    const restored = reopen(readAgentDraftCache(key, scope))

    expect(restored.tokens).toEqual([expect.objectContaining({ id: draft.tokens[0].id, label })])
    expect(reachesModel(restored)).toBe(true)
  })

  it('reaches the model from the queued message and again after that message is edited', () => {
    const parts = send(draft)
    expect(reachesModel(draft)).toBe(true)

    const edited = createEditableMessageDraft(parts, 'message')
    const reopened = reopen({ text: edited.text, tokens: edited.draftTokens })

    expect(reopened.text).toBe(text)
    expect(reachesModel(reopened)).toBe(true)
  })

  it('comes back as a chip from input history', () => {
    const applyDraft = vi.fn<(recalled: ComposerSerializedDraft) => void>()
    const parts = send(draft)
    const historyText = getComposerHistoryText(parts)
    const history = renderHook(() => useInputHistory({ applyDraft }))

    act(() => history.result.current.saveHistory(historyText, getComposerHistoryMentions(parts, historyText)))
    history.rerender()
    act(() => void history.result.current.navigateHistory('up', { text: '', tokens: [] }))

    const recalled = reopen(applyDraft.mock.calls[0][0])
    expect(recalled.text).toBe(text)
    expect(reachesModel(recalled)).toBe(true)
  })

  it('does not revive a chip for the same text typed by hand afterwards', () => {
    const applyDraft = vi.fn<(recalled: ComposerSerializedDraft) => void>()
    const parts = send(draft)
    const history = renderHook(() => useInputHistory({ applyDraft }))

    act(() => history.result.current.saveHistory(text, getComposerHistoryMentions(parts, text)))
    history.rerender()
    act(() => history.result.current.saveHistory(text))
    history.rerender()
    act(() => void history.result.current.navigateHistory('up', { text: '', tokens: [] }))

    expect(applyDraft).toHaveBeenCalledWith({ text, tokens: [] }, { source: 'history' })
  })

  it('is copied and exported by its name, never by its id', () => {
    const parts = send(draft)

    expect(getComposerTextFromParts(parts)).toBe(text)
    expect(createComposerRichClipboardContentFromParts(parts)?.plainText).toBe(text)
  })
})
