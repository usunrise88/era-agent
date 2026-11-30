import { parseDialogistMentionTokenId } from '@shared/ai/dialogist'
import type { CherryMessagePart } from '@shared/data/types/message'
import { readCherryMeta, withCherryMeta } from '@shared/data/types/uiParts'

export const AGENT_SESSION_FOLLOWUPS_CACHE_KEY = (topicId: string) => `agent.session.followups.${topicId}` as const

export interface AgentSessionFollowup {
  id: string
  revision: number
  parts: CherryMessagePart[]
}

export type AgentSessionFollowupChange =
  | { type: 'edit'; inputId: string; revision: number; text: string }
  | { type: 'reorder'; before: string[]; after: string[] }
  | { type: 'withdraw'; inputId: string }

type TextPart = Extract<CherryMessagePart, { type: 'text' }>

function splitFollowupText(part: TextPart) {
  const composer = readCherryMeta(part)?.composer
  const tokens = [...(composer?.tokens ?? [])].sort((a, b) => a.textOffset - b.textOffset || a.index - b.index)
  let text = ''
  let cursor = 0
  const anchors = tokens.map((token) => {
    const offset = Math.min(part.text.length, Math.max(cursor, token.textOffset))
    text += part.text.slice(cursor, offset)
    const prompt = token.promptText
    // A mention is part of what the person typed, so it stays in the editable text.
    const hidden = !parseDialogistMentionTokenId(token.id)
    const embedded = hidden && prompt && part.text.startsWith(prompt, offset) ? prompt : ''
    cursor = offset + embedded.length
    return { token, embedded }
  })
  return { text: text + part.text.slice(cursor), composer, anchors }
}

export function readFollowupText(parts: readonly CherryMessagePart[]): string {
  const text = parts.find((part) => part.type === 'text')
  return text ? splitFollowupText(text).text : ''
}

/** Where each mention stands in edited text; longer names first, so one cannot claim part of another. */
function placeMentions(text: string, tokens: readonly { id: string; label: string }[]) {
  const places = new Map<object, number>()
  const taken: Array<[start: number, end: number]> = []
  const mentions = tokens.filter((token) => parseDialogistMentionTokenId(token.id))
  for (const token of mentions.sort((a, b) => b.label.length - a.label.length)) {
    for (let at = text.indexOf(token.label); at >= 0; at = text.indexOf(token.label, at + 1)) {
      const end = at + token.label.length
      if (taken.some(([from, to]) => at < to && end > from)) continue
      taken.push([at, end])
      places.set(token, at)
      break
    }
  }
  return places
}

/** Keep the managed tokens in the queued text part when replacing its user-authored text. */
export function replaceFollowupText(part: TextPart, text: string): TextPart {
  const previous = splitFollowupText(part)
  if (!previous.composer) return { ...part, text }
  if (text === previous.text) return part
  let content = text
  const mentions = placeMentions(
    text,
    previous.anchors.map(({ token }) => token)
  )
  const tokens = previous.anchors.flatMap(({ token, embedded }) => {
    // A mention the person deleted is gone.
    if (parseDialogistMentionTokenId(token.id)) {
      const at = mentions.get(token)
      return at === undefined ? [] : [{ ...token, textOffset: at }]
    }
    const textOffset = content.length
    if (!embedded) return [{ ...token, textOffset }]
    // Include the separator in the managed span so the editor restores the typed text exactly.
    const promptText = content && !embedded.startsWith('\n') ? `\n${embedded}` : embedded
    content += promptText
    return [{ ...token, textOffset, promptText }]
  })
  return withCherryMeta({ ...part, text: content }, { composer: { ...previous.composer, tokens } })
}
