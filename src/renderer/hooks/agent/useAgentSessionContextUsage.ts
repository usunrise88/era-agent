import { useRef } from 'react'

import type { ThreadContextUsage } from '@cherrystudio/agent-runtime'
import { useSharedCacheValue } from '@renderer/data/hooks/useCache'
import { AGENT_SESSION_CONTEXT_USAGE_CACHE_KEY } from '@shared/ai/agentSessionContextUsage'
import type { Model } from '@shared/data/types/model'

interface AgentSessionContextUsageState {
  usage: ThreadContextUsage | null
  percentage: number | null
  maxTokens: number | null
}

const EMPTY_USAGE_STATE: AgentSessionContextUsageState = {
  usage: null,
  percentage: null,
  maxTokens: null
}

function toUsageState(usage: ThreadContextUsage | null): AgentSessionContextUsageState {
  const maxTokens = usage?.contextWindow ?? null
  const percentage =
    usage?.used && maxTokens ? Math.round(Math.min(100, Math.max(0, (usage.used.tokens / maxTokens) * 100))) : null
  return { usage, percentage, maxTokens }
}

export function useAgentSessionContextUsage(
  sessionId: string | undefined,
  model?: Model
): AgentSessionContextUsageState {
  const cached = useSharedCacheValue(AGENT_SESSION_CONTEXT_USAGE_CACHE_KEY(sessionId ?? '__none__'))
  const retainedRef = useRef<{
    sessionId: string
    modelId: string | undefined
    state: AgentSessionContextUsageState
  } | null>(null)

  if (!sessionId) {
    retainedRef.current = null
    return EMPTY_USAGE_STATE
  }

  if (
    retainedRef.current &&
    (retainedRef.current.sessionId !== sessionId || (model && retainedRef.current.modelId !== model.id))
  ) {
    retainedRef.current = null
  }

  if (cached && model && cached.modelId && cached.modelId !== model.id) {
    retainedRef.current = null
    return EMPTY_USAGE_STATE
  }

  const result = cached?.result
  if (result?.status === 'confirmed') {
    const nextState = toUsageState(result.value)
    if (result.value.used && nextState.percentage !== null) {
      retainedRef.current = { sessionId, modelId: model?.id ?? cached?.modelId, state: nextState }
    } else {
      retainedRef.current = null
    }
    return nextState
  }

  if (
    result?.status === 'unsupported' ||
    result?.status === 'rejected' ||
    (result?.status === 'unknown' && (result.error.code === 'compacted' || result.error.code === 'reset'))
  ) {
    retainedRef.current = null
    return EMPTY_USAGE_STATE
  }

  return retainedRef.current?.state ?? EMPTY_USAGE_STATE
}
