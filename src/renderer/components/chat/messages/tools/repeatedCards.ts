/** Which result cards of a conversation only repeat one already shown earlier in the same turn. */

import { isToolUIPart } from 'ai'
import { isEqual } from 'es-toolkit'
import type { TFunction } from 'i18next'

import type { McpToolResponse } from '@renderer/types/mcpTool'
import { hasDialogistCard } from '@shared/ai/dialogist'
import type { DeferredToolResultRef } from '@shared/ai/transport'
import type { CherryMessagePart } from '@shared/data/types/message'

import type { MessageListItem } from '../types'
// eslint-disable-next-line barrel/closed -- The agent barrel carries the card components, which import the list that imports this.
import { getInlineResultContent, mayHaveInlineResult } from './agent/inlineResultContent'
// eslint-disable-next-line barrel/closed -- The agent barrel carries the card components, which import the list that imports this.
import { getReportArtifactsViewModel, isReportArtifactsToolResponse } from './agent/reportArtifactsViewModel'
// eslint-disable-next-line barrel/closed -- The agent barrel carries the card components, which import the list that imports this.
import { getSessionToolTargets, isCherrySessionToolResponse } from './agent/sessionToolResult'
import { dialogistCardButtons, dialogistCardTarget } from './mcp/dialogist/dialogistCardActions'
import { cardOfCall, storedCard } from './mcp/dialogist/dialogistCardSource'
import { formatFact, formatPeriod, statusView } from './mcp/dialogist/dialogistLabels'
import { previewToolResponse, toolOutputReference } from './toolOutputPreview'
import { hasPartParentToolCallId } from './toolParentMetadata'
import { buildToolResponseFromPart, type ToolResponseLike } from './toolResponse'

/** The card of a message's report_artifacts calls; one per message. */
export const REPORT_ARTIFACTS_CARD_ID = 'report-artifacts'

export interface ShownCard {
  id: string
  /** What the user would see and open: equal values are the same card. */
  content: unknown
}

/** What one part was found to draw, kept while the part and the loaded output it was read from stay. */
interface ReadPart {
  messageId: string
  deferred?: Parameters<CardReader['load']>
  output?: unknown
  cards: readonly ShownCard[]
}

export interface CardReader {
  topicId: string
  isDialogistServer?: (serverId: string) => boolean
  /** The loaded output of a deferred response; undefined until it arrives. */
  load: (ref: DeferredToolResultRef, purpose: 'preview' | 'full') => unknown
  cache: WeakMap<CherryMessagePart, ReadPart>
}

export const repeatedCardKey = (messageId: string, cardId: string) => `${messageId}\n${cardId}`

/** Cards are compared by the words and figures they show, so one fixed wording serves every interface language. */
const t = ((key: string, options?: object) => `${key}${JSON.stringify(options)}`) as TFunction
const LANGUAGE = 'en-US'

/** The card's data with every value worded as drawn, so a difference nobody can see does not count. */
function dialogistContent(call: McpToolResponse, part: CherryMessagePart, response: unknown) {
  if (call.status !== 'done' || (response as { isError?: boolean } | undefined)?.isError === true) return null
  const card = cardOfCall(call, storedCard(part), response)
  if (!card) return null
  const shown = JSON.stringify(card, (key, value) => {
    if (value === undefined) return value
    if (key === 'status') return statusView(value, t)
    if (key === 'period') return formatPeriod(value, LANGUAGE)
    return value?.kind ? formatFact(value, t, LANGUAGE) : value
  })
  return {
    dialogist: JSON.parse(shown),
    buttons: dialogistCardButtons(card, dialogistCardTarget(card, call.arguments))
  }
}

function readCall(part: CherryMessagePart, call: ToolResponseLike, messageId: string, reader: CardReader): ReadPart {
  const none: ReadPart = { messageId, cards: [] }
  const isDialogist = call.tool.type === 'mcp' && !!reader.isDialogistServer?.((call as McpToolResponse).tool.serverId)
  // Only a call that can draw a card is worth reading, let alone fetching.
  const drawsCard = isDialogist
    ? call.status === 'done' && hasDialogistCard(call.tool.name, call.arguments)
    : isCherrySessionToolResponse(call) || mayHaveInlineResult(call)
  if (!drawsCard) return none

  // A stored card needs no answer, exactly as the card component reads it.
  const reference =
    isDialogist && storedCard(part)
      ? undefined
      : toolOutputReference(call.response, reader.topicId, messageId, call.toolCallId)
  const deferred: ReadPart['deferred'] = reference && [reference.$deferredToolResult, isDialogist ? 'full' : 'preview']
  const output = deferred && reader.load(...deferred)

  const cards: ShownCard[] = []
  if (isDialogist) {
    const content = dialogistContent(call as McpToolResponse, part, reference ? output : call.response)
    if (content) cards.push({ id: call.id, content })
  } else {
    const preview = reference ? previewToolResponse(call, reference, output) : call
    const content = getInlineResultContent(preview)
    if (content) cards.push({ id: call.id, content })
    for (const { renderKey, ...target } of getSessionToolTargets(preview)) {
      cards.push({ id: renderKey, content: { session: target } })
    }
  }
  return { messageId, deferred, output, cards }
}

/** An output once read stays decisive even after the result cache lets it go. */
function cachedCards(part: CherryMessagePart, messageId: string, reader: CardReader) {
  const known = reader.cache.get(part)
  if (known?.messageId !== messageId) return undefined
  const output = known.deferred && reader.load(...known.deferred)
  return output === undefined || output === known.output ? known.cards : undefined
}

/** The cards a message draws, in the order of its calls. */
export function cardsOfMessage(
  messageId: string,
  parts: readonly CherryMessagePart[],
  reader: CardReader
): ShownCard[] {
  const seen = new Set<string>()
  const reports: ToolResponseLike[] = []
  const cards = parts.flatMap((part) => {
    // A subagent's calls belong to its own view, not to the cards of this message.
    if (!isToolUIPart(part) || hasPartParentToolCallId(part) || seen.has(part.toolCallId)) return []
    seen.add(part.toolCallId)
    const known = cachedCards(part, messageId, reader)
    if (known) return known
    const call = buildToolResponseFromPart(part, messageId)
    if (!call) return []
    if (isReportArtifactsToolResponse(call)) {
      reports.push(call)
      return []
    }
    const read = readCall(part, call, messageId, reader)
    reader.cache.set(part, read)
    return read.cards
  })
  const artifacts = getReportArtifactsViewModel(reports)
  if (artifacts) cards.push({ id: REPORT_ARTIFACTS_CARD_ID, content: { artifacts } })
  return cards
}

/**
 * Keys of the cards that repeat an earlier one of their turn. A turn runs from a user message to the next one;
 * replies sharing a parent are alternatives to each other (retry, several models), so each counts on its own.
 */
export function findRepeatedCards(
  messages: readonly MessageListItem[],
  cardsOf: (message: MessageListItem) => readonly ShownCard[]
): Set<string> {
  const replies = new Map<string, number>()
  for (const { role, parentId } of messages) {
    if (role === 'assistant' && parentId) replies.set(parentId, (replies.get(parentId) ?? 0) + 1)
  }
  const repeated = new Set<string>()
  let turn: unknown[] = []
  for (const message of messages) {
    if (message.role === 'user') {
      turn = []
      continue
    }
    const shown = message.parentId && (replies.get(message.parentId) ?? 0) > 1 ? [] : turn
    for (const { id, content } of cardsOf(message)) {
      if (shown.some((earlier) => isEqual(earlier, content))) repeated.add(repeatedCardKey(message.id, id))
      else shown.push(content)
    }
  }
  return repeated
}
