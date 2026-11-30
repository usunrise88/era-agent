/** Where a card comes from, kept free of React so the agent path can be tested from Main to here. */

import { isToolUIPart } from 'ai'

import type { McpToolResponse } from '@renderer/types/mcpTool'
import { buildDialogistCard, DIALOGIST_CARD_KEY, type DialogistCard, dialogistCardSchema } from '@shared/ai/dialogist'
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

/** The stored card, or one built from the answer the part still carries (other runtimes, older messages). */
export function cardOfCall(
  call: McpToolResponse,
  stored: DialogistCard | undefined,
  response: unknown
): DialogistCard | null {
  if (stored) return stored
  return response === undefined ? null : buildDialogistCard(call.tool.name, response, call.arguments)
}
