import { useMemo } from 'react'

import { useToolResult } from '@renderer/hooks/useToolResult'
import type { DeferredToolOutput } from '@shared/ai/transport'

import { useMessagePartsScopeId } from '../blocks/MessagePartsContext'
import { useOptionalMessageListTopicId } from '../MessageListProvider'
import { previewToolResponse, toolOutputReference } from './toolOutputPreview'
import type { ToolResponseLike } from './toolResponse'

export function useToolOutputReference(response: unknown, toolCallId?: string): DeferredToolOutput | undefined {
  const scopeMessageId = useMessagePartsScopeId()
  const topicId = useOptionalMessageListTopicId()
  return useMemo(
    () => toolOutputReference(response, topicId, scopeMessageId, toolCallId),
    [response, scopeMessageId, toolCallId, topicId]
  )
}

export function useToolResponsePreview<T extends ToolResponseLike>(toolResponse: T, enabled = true) {
  const deferredOutput = useToolOutputReference(toolResponse.response, toolResponse.toolCallId)
  const { output, generation } = useToolResult(enabled ? deferredOutput?.$deferredToolResult : undefined, 'preview')
  const preview = useMemo(
    () => (enabled && deferredOutput ? previewToolResponse(toolResponse, deferredOutput, output) : toolResponse),
    [deferredOutput, enabled, output, toolResponse]
  )
  return { toolResponse: preview, deferredOutput, generation }
}
