import type { TFunction } from 'i18next'
import { useCallback, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

import { loggerService } from '@logger'
import type { DialogistCardAction } from '@renderer/components/chat/messages/tools/mcp/dialogist/dialogistCardActions'
import { formatFact, formatLabel } from '@renderer/components/chat/messages/tools/mcp/dialogist/dialogistLabels'
import { addPickedFilesToKnowledgeBase } from '@renderer/enterprise/atlas/ChatKnowledgeUpload'
import { showAtlasAgentsDialog } from '@renderer/enterprise/atlas/knowledgeBasePopups'
import { useCurrentTabId } from '@renderer/hooks/tab'
import { ipcApi } from '@renderer/ipc'
import { type ComposerRequest, composerRequestService } from '@renderer/services/ComposerRequestService'
import { buildAgentSessionTopicId } from '@shared/ai/agentSessionTopic'
import {
  type DialogistCard,
  type DialogistField,
  dialogistMentionLabel,
  type DialogistMentionType,
  parseDialogistMentionTokenId
} from '@shared/ai/dialogist'

import { createDialogistMentionToken, DIALOGIST_MENTION_TYPE_KEYS } from './useDialogistMentions'

const logger = loggerService.withContext('useDialogistCardActions')

const REQUEST_KEYS = {
  agent_changes: 'message.tools.dialogist.request.agent_changes',
  agent_versions: 'message.tools.dialogist.request.agent_versions',
  repeat_run: 'message.tools.dialogist.request.repeat_run',
  run_report: 'message.tools.dialogist.request.run_report',
  test_agent: 'message.tools.dialogist.request.test_agent'
} as const

/** An object as a request names it: `@type:name`, a chip carrying the id when one can travel in it. */
function mention(type: DialogistMentionType, id: string | undefined, name: string, t: TFunction) {
  const chip = id && createDialogistMentionToken(type, id, name, t(DIALOGIST_MENTION_TYPE_KEYS[type]))
  return {
    label: dialogistMentionLabel(type, name),
    chip: chip && parseDialogistMentionTokenId(chip.id) ? chip : undefined
  }
}

function request(text: string, named?: ReturnType<typeof mention>): ComposerRequest {
  if (!named?.chip) return { text }
  return { text, chip: { ...named.chip, index: 0, textOffset: text.indexOf(named.label) } }
}

/** What tells apart an object that has no name to quote: `(Robot: …, Started: …)`. */
function described(card: DialogistCard, fields: DialogistField[], t: TFunction, language: string): string {
  const facts = card.blocks
    .flatMap((block) => (block.type === 'fields' ? block.items : []))
    .filter((item) => item.label.field && fields.includes(item.label.field))
    .map((item) => `${formatLabel(item.label, t, language)}: ${formatFact(item.value, t, language)}`)
  return facts.length ? `(${facts.join(', ')})` : ''
}

/** A source card names its base only by id; the `@` menu's list knows what that base is called. */
async function knowledgeBaseName(id: string): Promise<string | undefined> {
  try {
    const list = await ipcApi.request('dialogist.entities.list', { type: 'knowledge_base' })
    return list.entities.find((entity) => entity.id === id)?.name
  } catch (error) {
    logger.warn('Failed to name a knowledge base', error as Error)
    return undefined
  }
}

/** The text for a button that prepares a request; nothing is sent and no tool is called here. */
async function prepare(
  { id, card, targetId, source }: DialogistCardAction,
  t: TFunction,
  language: string
): Promise<ComposerRequest | undefined> {
  // A name comes from the product's data: it stays on its line, as a mention's name does.
  const quoted = (name: string) => t('message.tools.dialogist.request.quoted', { name: name.replace(/\s+/g, ' ') })
  const subject = card.subject
  switch (id) {
    case 'ask_base': {
      if (!subject) return undefined
      const base = mention('knowledge_base', targetId, subject, t)
      // The question itself is the person's to type.
      return request(`${base.label} `, base)
    }
    case 'test_agent':
    case 'agent_versions':
    case 'agent_changes': {
      if (!subject) return undefined
      const agent = mention('agent', targetId, subject, t)
      return request(t(REQUEST_KEYS[id], { agent: agent.label }), agent)
    }
    case 'reindex_source': {
      if (!source) return undefined
      const name = targetId && (await knowledgeBaseName(targetId))
      if (!name) return { text: t('message.tools.dialogist.request.reindex_source', { source: quoted(source) }) }
      const base = mention('knowledge_base', targetId, name, t)
      const values = { source: quoted(source), base: base.label }
      return request(t('message.tools.dialogist.request.reindex_source_in', values), base)
    }
    case 'analyze_conversation': {
      const details = described(card, ['robot', 'started'], t, language)
      return { text: t('message.tools.dialogist.request.analyze_conversation', { details }).trim() }
    }
    case 'run_report':
    case 'repeat_run': {
      const run = subject ? quoted(subject) : described(card, ['created'], t, language)
      return { text: t(REQUEST_KEYS[id], { run }).trim() }
    }
    default:
      return undefined
  }
}

/**
 * Carries out the buttons of Dialogist cards for one Agent session: a request goes into its input field
 * for the person to send, and the app's own windows open where one exists. `undefined` while the session
 * has no input field.
 */
export function useDialogistCardActions(sessionId: string) {
  const { t, i18n } = useTranslation()
  const tabId = useCurrentTabId()
  const topicId = buildAgentSessionTopicId(sessionId)
  const hasInput = useSyncExternalStore(
    composerRequestService.subscribe,
    () => !!composerRequestService.getDestination(tabId, topicId)
  )

  const run = useCallback(
    async (action: DialogistCardAction) => {
      const { id, card, targetId } = action
      if (id === 'add_files' || id === 'connect_agents') {
        if (!targetId || !card.subject) return
        const base = { id: targetId, name: card.subject }
        if (id === 'add_files') await addPickedFilesToKnowledgeBase(sessionId, base)
        else await showAtlasAgentsDialog(base)
        return
      }
      const prepared = await prepare(action, t, i18n.language)
      // Asked for again: the input field may have gone while a name was looked up.
      if (prepared) composerRequestService.getDestination(tabId, topicId)?.(prepared)
    },
    [i18n.language, sessionId, t, tabId, topicId]
  )

  return hasInput ? run : undefined
}
