import { normalizeToolOutputResponse } from '@renderer/utils/message/toolOutput'
import {
  type DeferredToolOutput,
  envelopeDisplayExcerpt,
  isDeferredToolOutput,
  isPersistedToolOutput
} from '@shared/ai/transport'

import type { ToolResponseLike } from './toolResponse'

/** Where the full output of a response too large to travel with its message can be read. */
export function toolOutputReference(
  response: unknown,
  topicId: string | undefined,
  messageId: string | undefined,
  toolCallId: string | undefined
): DeferredToolOutput | undefined {
  if (isDeferredToolOutput(response)) return response
  if (isPersistedToolOutput(response) && topicId && messageId && toolCallId) {
    const ref = response.$persistedToolOutput
    return {
      $deferredToolResult: { topicId, messageId, toolCallId },
      excerpt: envelopeDisplayExcerpt(ref),
      ...(ref.shape === 'entities' ? { skeleton: ref.skeleton } : {})
    }
  }
  return undefined
}

/** The response a card reads while only `output`, if anything, of a deferred one has loaded. */
export function previewToolResponse<T extends ToolResponseLike>(
  toolResponse: T,
  deferredOutput: DeferredToolOutput,
  output: unknown
) {
  const preview = output ?? deferredOutput.skeleton
  if (preview !== undefined) return { ...toolResponse, response: normalizeToolOutputResponse(preview) }
  const excerpt = deferredOutput.excerpt
  return {
    ...toolResponse,
    response: excerpt
      ? normalizeToolOutputResponse([excerpt.head, '…', excerpt.tail].filter(Boolean).join('\n'))
      : undefined
  }
}
