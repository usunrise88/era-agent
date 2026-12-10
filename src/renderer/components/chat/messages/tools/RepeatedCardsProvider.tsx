import { isToolUIPart } from 'ai'
import { isEqual } from 'es-toolkit'
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useReducer, useRef } from 'react'

import { useProjectedToolParts } from '@renderer/hooks/agent/useAgentToolParts'
import { messageProjectionService, toolResultService } from '@renderer/services/aiTransport'
import { messagePartsAt, type MessagePartRows } from '@renderer/utils/message/messagePartRows'
import type { ProjectionTarget } from '@shared/ai/messageProjection'
import type { CherryMessagePart } from '@shared/data/types/message'

import type { MessageListItem } from '../types'
import { type CardReader, cardsOfMessage, findRepeatedCards, repeatedCardKey } from './repeatedCards'

const NONE: ReadonlySet<string> = new Set()
const RepeatedCardsContext = createContext(NONE)

const isToolPart = (part: CherryMessagePart) => isToolUIPart(part)

/**
 * Decides from the messages' data, not from what happens to be mounted, which result cards repeat an earlier
 * one of the same turn, so streaming, reopening a conversation and list virtualization agree.
 */
export function RepeatedCardsProvider({
  messages,
  partsByMessageId,
  liveRows,
  target,
  topicId,
  isDialogistServer,
  children
}: {
  messages: readonly MessageListItem[]
  partsByMessageId: MessagePartRows
  /** The rows and view whose tool calls change without the messages changing. */
  liveRows: MessagePartRows
  target?: ProjectionTarget
  topicId: string
  isDialogistServer?: (serverId: string) => boolean
  children: ReactNode
}) {
  const liveParts = useProjectedToolParts(target, liveRows, isToolPart)
  const [loaded, onLoaded] = useReducer((count: number) => count + 1, 0)
  // A new server check can change what a part draws, so it starts the cache over.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cache = useMemo<CardReader['cache']>(() => new WeakMap(), [isDialogistServer])
  const previous = useRef(NONE)

  const { repeated, loads } = useMemo(() => {
    const loads: Parameters<CardReader['load']>[] = []
    const reader: CardReader = {
      topicId,
      isDialogistServer,
      cache,
      load: (ref, purpose) => {
        loads.push([ref, purpose])
        const result = toolResultService.getSnapshot(ref, { purpose })
        return result.status === 'ready' && result.purpose !== 'text-range' ? result.output : undefined
      }
    }
    const next = findRepeatedCards(messages, ({ id }) => {
      const parts = messagePartsAt(partsByMessageId, id)
      return parts ? cardsOfMessage(id, messageProjectionService.readParts(parts), reader) : []
    })
    if (!isEqual(previous.current, next)) previous.current = next
    return { repeated: previous.current, loads: JSON.stringify(loads) }
    // `liveParts` and `loaded` say that the parts or the outputs read above have changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cache, isDialogistServer, liveParts, loaded, messages, partsByMessageId, topicId])

  useEffect(() => {
    const unsubscribe = (JSON.parse(loads) as Parameters<CardReader['load']>[]).map(([ref, purpose]) =>
      toolResultService.subscribe(ref, { purpose }, onLoaded)
    )
    return () => unsubscribe.forEach((stop) => stop())
  }, [loads])

  return <RepeatedCardsContext value={repeated}>{children}</RepeatedCardsContext>
}

/** Whether a card of this message was already shown earlier in its turn. */
export function useIsRepeatedCard(messageId: string | undefined): (cardId: string) => boolean {
  const repeated = use(RepeatedCardsContext)
  return useCallback((cardId) => !!messageId && repeated.has(repeatedCardKey(messageId, cardId)), [messageId, repeated])
}
