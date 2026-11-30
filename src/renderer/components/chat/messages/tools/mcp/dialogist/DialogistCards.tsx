import { isToolUIPart } from 'ai'
import { memo, useMemo } from 'react'

import { useOptionalMessageListUi } from '@renderer/components/chat/messages/MessageListProvider'
import { useProjectionPart } from '@renderer/hooks/agent/useProjectionPart'
import { useToolResult } from '@renderer/hooks/useToolResult'
import { describeDialogistTool } from '@shared/ai/dialogist'
import type { CherryMessagePart } from '@shared/data/types/message'

import { useToolOutputReference } from '../../useToolResponsePreview'
import { cardOfCall, mcpCall, storedCard } from './dialogistCardSource'
import { classifyDialogistError } from './dialogistLabels'
import { DialogistErrorCard, DialogistLoadingCard, DialogistResultCard } from './DialogistResultCard'

interface Entry {
  part: CherryMessagePart
  index: number
  partId?: string
}

function errorText(response: unknown): string {
  const content = (response as { content?: Array<{ text?: unknown }> } | undefined)?.content
  return Array.isArray(content)
    ? content.map((block) => (typeof block.text === 'string' ? block.text : '')).join('\n')
    : ''
}

const CallCard = memo(function CallCard({
  part: fallback,
  partId,
  messageId,
  isActive
}: {
  part: CherryMessagePart
  partId: string
  messageId: string
  isActive: boolean
}) {
  const getProductUrl = useOptionalMessageListUi()?.getDialogistProductUrl
  const part = useProjectionPart(partId, fallback) ?? fallback
  const call = useMemo(() => mcpCall(part, partId), [part, partId])
  const stored = useMemo(() => storedCard(part), [part])
  const done = call?.status === 'done' || call?.status === 'error'
  const deferred = useToolOutputReference(call?.response, call?.id)
  // Without a stored card (another runtime, an older message) an oversized answer is fetched whole.
  const fetched = useToolResult(done && !stored ? deferred?.$deferredToolResult : undefined, 'full')
  const response = deferred ? fetched.output : call?.response
  const toolName = call?.tool.name ?? ''
  const failed = call?.status === 'error' || call?.response?.isError === true
  const card = useMemo(
    () => (call?.status === 'done' && !failed ? cardOfCall(call, stored, response) : null),
    [call, failed, response, stored]
  )

  if (!call || call.status === 'cancelled') return null
  const about = describeDialogistTool(toolName)
  if (failed) return <DialogistErrorCard {...about} error={classifyDialogistError(errorText(response))} />
  if (!done) {
    // Waiting for a person's approval is not running; a settled message has nothing left running.
    if (!isActive || (isToolUIPart(part) && part.state === 'approval-requested')) return null
    return <DialogistLoadingCard {...about} />
  }
  if (!card) return deferred && fetched.isLoading ? <DialogistLoadingCard {...about} /> : null
  return (
    <DialogistResultCard
      card={card}
      productUrl={getProductUrl?.(card.product)}
      id={`dialogist:${call.id}`}
      messageId={messageId}
    />
  )
})

/**
 * Cards for the message's calls to the managed Dialogist server, outside the tool history so they are
 * visible without opening anything. Arguments and the raw answer stay in each call's tool block.
 */
export function DialogistCards({
  messageId,
  entries,
  isActive
}: {
  messageId: string
  entries: readonly Entry[]
  isActive: boolean
}) {
  const isDialogistServer = useOptionalMessageListUi()?.isDialogistServer
  const calls = useMemo(() => {
    if (!isDialogistServer) return []
    const seen = new Set<string>()
    return entries.flatMap(({ part, index, partId: id }) => {
      const partId = id ?? `${messageId}-part-${index}`
      const call = mcpCall(part, partId)
      // The gate is the server, never the tool's name: another server's `atlas_search` gets no card.
      if (!call || !isDialogistServer(call.tool.serverId) || seen.has(call.id)) return []
      seen.add(call.id)
      return [{ part, partId }]
    })
  }, [entries, isDialogistServer, messageId])

  if (!calls.length) return null
  return (
    <div data-testid="dialogist-cards" className="mb-2 flex min-w-0 flex-col gap-1.5">
      {calls.map(({ part, partId }) => (
        <CallCard key={partId} part={part} partId={partId} messageId={messageId} isActive={isActive} />
      ))}
    </div>
  )
}
