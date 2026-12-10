import { memo, useMemo } from 'react'

import { useOptionalMessageListUi } from '@renderer/components/chat/messages/MessageListProvider'
import { useProjectionPart } from '@renderer/hooks/agent/useProjectionPart'
import { useToolResult } from '@renderer/hooks/useToolResult'
import { hasDialogistCard } from '@shared/ai/dialogist'
import type { CherryMessagePart } from '@shared/data/types/message'

import { useIsRepeatedCard } from '../../RepeatedCardsProvider'
import { useToolOutputReference } from '../../useToolResponsePreview'
import { cardOfCall, mcpCall, storedCard } from './dialogistCardSource'
import { DialogistResultCard } from './DialogistResultCard'

interface Entry {
  part: CherryMessagePart
  index: number
  partId?: string
}

const CallCard = memo(function CallCard({
  part: fallback,
  partId,
  messageId
}: {
  part: CherryMessagePart
  partId: string
  messageId: string
}) {
  const getProductUrl = useOptionalMessageListUi()?.getDialogistProductUrl
  const isRepeated = useIsRepeatedCard(messageId)
  const part = useProjectionPart(partId, fallback) ?? fallback
  const call = useMemo(() => mcpCall(part, partId), [part, partId])
  const stored = useMemo(() => storedCard(part), [part])
  // A running or failed call, and a tool without a card, stay the plain line of the tool history.
  const answered = !!call && call.status === 'done' && hasDialogistCard(call.tool.name, call.arguments)
  const deferred = useToolOutputReference(call?.response, call?.id)
  // Without a stored card (another runtime, an older message) an oversized answer is fetched whole.
  const fetched = useToolResult(answered && !stored ? deferred?.$deferredToolResult : undefined, 'full')
  const response = deferred ? fetched.output : call?.response
  const card = useMemo(
    () => (answered && response?.isError !== true && call ? cardOfCall(call, stored, response) : null),
    [answered, call, response, stored]
  )

  // A repeat stays only as its line in the tool history.
  if (!call || !card || isRepeated(call.id)) return null
  return (
    <DialogistResultCard
      card={card}
      args={call.arguments}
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
export function DialogistCards({ messageId, entries }: { messageId: string; entries: readonly Entry[] }) {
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
    <div data-testid="dialogist-cards" className="mb-2 flex min-w-0 flex-col gap-1.5 empty:hidden">
      {calls.map(({ part, partId }) => (
        <CallCard key={partId} part={part} partId={partId} messageId={messageId} />
      ))}
    </div>
  )
}
