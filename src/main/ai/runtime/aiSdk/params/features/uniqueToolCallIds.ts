/**
 * Chat completions servers may reuse tool call ids: YandexGPT sends the function's name, some local servers
 * a counter. Agent history needs them unique, so a repeat broke the reply and left the model being asked
 * the same thing again and again. Each id is made unique as it arrives and restored in history, where the
 * server that produced it sees what it sent.
 */
import { createHash, randomUUID } from 'node:crypto'

import type {
  LanguageModelV3Content,
  LanguageModelV3Middleware,
  LanguageModelV3Prompt,
  LanguageModelV3StreamPart
} from '@ai-sdk/provider'

import { definePlugin } from '@cherrystudio/ai-core'
import { ENDPOINT_TYPE } from '@shared/data/types/model'

import type { RequestFeature } from '../feature'

// `_era`, four digits naming the provider that sent the id, eight random ones.
const TAGGED_ID = /^(.+)_era([0-9a-f]{4})[0-9a-f]{8}$/

const providerTag = (providerId: string) => createHash('sha256').update(providerId).digest('hex').slice(0, 4)

/** Restores the ids this provider sent; ids from another provider stay unique, as it may reject repeats. */
function restoreIds(prompt: LanguageModelV3Prompt, tag: string): LanguageModelV3Prompt {
  const restore = (id: string) => {
    const match = TAGGED_ID.exec(id)
    return match?.[2] === tag ? match[1] : id
  }
  return prompt.map((message) => {
    if (message.role !== 'assistant' && message.role !== 'tool') return message
    const content = message.content.map((part) =>
      'toolCallId' in part ? { ...part, toolCallId: restore(part.toolCallId) } : part
    )
    return { ...message, content }
  })
}

/** Gives the calls of one response unique ids, keeping the parts of one call together. */
function createIdTagger(tag: string) {
  const unique = (id: string) => `${id}_era${tag}${randomUUID().slice(0, 8)}`
  // Per original id: the call whose input is streaming, and the calls still waiting for their `tool-call`.
  const streaming = new Map<string, string>()
  const waiting = new Map<string, string[]>()
  const latest = new Map<string, string>()

  return <T extends LanguageModelV3StreamPart | LanguageModelV3Content>(part: T): T => {
    switch (part.type) {
      case 'tool-input-start': {
        const id = unique(part.id)
        streaming.set(part.id, id)
        waiting.set(part.id, [...(waiting.get(part.id) ?? []), id])
        return { ...part, id }
      }
      case 'tool-input-delta':
      case 'tool-input-end':
        return { ...part, id: streaming.get(part.id) ?? part.id }
      case 'tool-call': {
        const id = waiting.get(part.toolCallId)?.shift() ?? unique(part.toolCallId)
        latest.set(part.toolCallId, id)
        return { ...part, toolCallId: id }
      }
      case 'tool-result':
      case 'tool-approval-request':
        return { ...part, toolCallId: latest.get(part.toolCallId) ?? part.toolCallId }
      default:
        return part
    }
  }
}

export function createUniqueToolCallIdsMiddleware(providerId: string): LanguageModelV3Middleware {
  const tag = providerTag(providerId)
  return {
    specificationVersion: 'v3',

    transformParams: async ({ params }) => ({ ...params, prompt: restoreIds(params.prompt, tag) }),

    wrapGenerate: async ({ doGenerate }) => {
      const result = await doGenerate()
      return { ...result, content: result.content.map(createIdTagger(tag)) }
    },

    wrapStream: async ({ doStream }) => {
      const { stream, ...rest } = await doStream()
      const tagPart = createIdTagger(tag)
      return {
        ...rest,
        stream: stream.pipeThrough(
          new TransformStream<LanguageModelV3StreamPart, LanguageModelV3StreamPart>({
            transform: (part, controller) => controller.enqueue(tagPart(part))
          })
        )
      }
    }
  }
}

export const uniqueToolCallIdsFeature: RequestFeature = {
  name: 'unique-tool-call-ids',
  applies: (scope) =>
    scope.endpointType === ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS || scope.aiSdkProviderId === 'openai-compatible',
  contributeModelAdapters: ({ provider }) => [
    definePlugin({
      name: 'unique-tool-call-ids',
      // Last in the chain, so every other middleware sees the unique ids.
      enforce: 'post',
      configureContext: (context) => {
        context.middlewares ??= []
        context.middlewares.push(createUniqueToolCallIdsMiddleware(provider.id))
      }
    })
  ]
}
