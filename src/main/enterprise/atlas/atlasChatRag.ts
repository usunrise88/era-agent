import type { JSONValue, ProviderMetadata, UIMessage, UIMessageChunk } from 'ai'

import { application } from '@application'
import { loggerService } from '@logger'
import { resolveKnowledgeBaseScope } from '@main/ai/utils/knowledgeScope'
import type { Assistant } from '@shared/data/types/assistant'
import type { KnowledgeCitationReference } from '@shared/data/types/message'
import type { Model } from '@shared/data/types/model'
import type { AtlasCitation, AtlasRetrieveMode } from '@shared/ipc/schemas/atlas'
import { getActiveBrand } from '@shared/utils/brand'

import { buildAtlasRagContext } from './atlasRagContext'

const logger = loggerService.withContext('AtlasChatRag')

export interface AtlasChatRagResult {
  systemAppendix: string | null
  citations: AtlasCitation[]
  reference: KnowledgeCitationReference | null
}

export function extractLatestUserQuery(messages: readonly UIMessage[] | undefined): string {
  if (!messages?.length) return ''
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (message.role !== 'user') continue
    const text = message.parts
      .filter((part): part is Extract<typeof part, { type: 'text' }> => part.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim()
    if (text) return text
  }
  return ''
}

export async function resolveAtlasChatRag(input: {
  assistant?: Assistant
  requestKnowledgeBaseIds?: readonly string[]
  messages?: readonly UIMessage[]
  model: Model
  maxOutputTokens?: number
  mode?: AtlasRetrieveMode
  topK?: number
}): Promise<AtlasChatRagResult | null> {
  if (!getActiveBrand().features.atlasKnowledge) {
    return null
  }

  const targetKbIds = resolveKnowledgeBaseScope(input.assistant?.knowledgeBaseIds, input.requestKnowledgeBaseIds)
  if (targetKbIds.length === 0) {
    return null
  }

  const query = extractLatestUserQuery(input.messages)
  if (!query) {
    return null
  }

  const atlasService = application.getOptional('AtlasKnowledgeService')
  if (!atlasService) {
    return null
  }

  try {
    const response = await atlasService.retrieve({
      query,
      knowledgeBaseIds: targetKbIds,
      mode: input.mode ?? 'quality',
      topK: input.topK ?? 8
    })

    const built = buildAtlasRagContext(response.results, {
      contextWindow: input.model.contextWindow,
      maxOutputTokens: input.maxOutputTokens
    })

    if (built.includedChunks === 0) {
      return {
        systemAppendix:
          'No relevant fragments were found in the selected Atlas knowledge bases for this query. ' +
          'Answer only from confirmed conversation facts or inform the user that the knowledge bases had no matching entries.',
        citations: [],
        reference: null
      }
    }

    return {
      systemAppendix: built.promptSection,
      citations: built.citations,
      reference: built.reference
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.warn('Atlas chat RAG retrieve failed', { error: message, targetKbIds })
    return {
      systemAppendix: `Corporate Atlas knowledge base lookup failed (${message}). Inform the user clearly if the answer requires those knowledge bases.`,
      citations: [],
      reference: null
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function mergeCherryReferences(
  existing: ProviderMetadata | undefined,
  reference: KnowledgeCitationReference
): ProviderMetadata {
  const existingCherry = isRecord(existing?.cherry) ? existing.cherry : {}
  const existingRefs = Array.isArray(existingCherry.references) ? existingCherry.references : []
  return {
    ...existing,
    cherry: {
      ...existingCherry,
      references: [...existingRefs, reference as unknown as JSONValue]
    }
  }
}

export function withAtlasCitationMetadata(
  stream: ReadableStream<UIMessageChunk>,
  reference: KnowledgeCitationReference | null
): ReadableStream<UIMessageChunk> {
  if (!reference) {
    return stream
  }

  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if (chunk.type === 'text-end') {
          const existingMeta =
            'providerMetadata' in chunk ? (chunk.providerMetadata as ProviderMetadata | undefined) : undefined
          controller.enqueue({
            ...chunk,
            providerMetadata: mergeCherryReferences(existingMeta, reference)
          })
          return
        }
        controller.enqueue(chunk)
      }
    })
  )
}
