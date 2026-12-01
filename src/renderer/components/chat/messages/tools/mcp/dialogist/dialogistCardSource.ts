/** Where a card comes from, kept free of React so the agent path can be tested from Main to here. */

import { isToolUIPart } from 'ai'

import type { McpToolResponse } from '@renderer/types/mcpTool'
import {
  buildDialogistCard,
  DIALOGIST_CARD_KEY,
  type DialogistCard,
  dialogistCardSchema,
  hasDialogistCard,
  isDialogistCardShown
} from '@shared/ai/dialogist'
import type { CherryMessagePart } from '@shared/data/types/message'

import { buildToolResponseFromPart } from '../../toolResponse'

export function mcpCall(part: CherryMessagePart, partId: string): McpToolResponse | null {
  if (!isToolUIPart(part)) return null
  const response = buildToolResponseFromPart(part, partId)
  return response?.tool.type === 'mcp' ? (response as McpToolResponse) : null
}

/** The card Main built from the whole answer; one from another app version that no longer fits is ignored. */
export function storedCard(part: CherryMessagePart): DialogistCard | undefined {
  const metadata = (part as { resultProviderMetadata?: { cherry?: Record<string, unknown> } }).resultProviderMetadata
  const parsed = dialogistCardSchema.safeParse(metadata?.cherry?.[DIALOGIST_CARD_KEY])
  return parsed.success ? parsed.data : undefined
}

/**
 * The stored card, or one built from the answer the part still carries (other runtimes, older messages).
 * Today's rules decide for both, so a message saved earlier shows no card the app would not draw now.
 */
export function cardOfCall(
  call: McpToolResponse,
  stored: DialogistCard | undefined,
  response: unknown
): DialogistCard | null {
  if (!hasDialogistCard(call.tool.name, call.arguments)) return null
  if (stored) return isDialogistCardShown(stored) ? stored : null
  return response === undefined ? null : buildDialogistCard(call.tool.name, response, call.arguments)
}
