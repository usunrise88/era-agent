import type { UIMessage, UIMessageChunk } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { MockApplicationUtils } from '@test-mocks/main/application'

import { CitationType, ReferenceCategory } from '@shared/data/types/message'
import type { Model } from '@shared/data/types/model'
import type { AtlasRetrievedChunk } from '@shared/ipc/schemas/atlas'

import { resolveAtlasChatRag, withAtlasCitationMetadata } from '../atlasChatRag'
import { buildAtlasRagContext, resolveAtlasRagCharBudget } from '../atlasRagContext'

function makeChunk(overrides: Partial<AtlasRetrievedChunk> = {}): AtlasRetrievedChunk {
  return {
    text: 'Submit travel approval 5 business days prior to departure.',
    score: 0.91,
    source_id: 'src-1',
    knowledge_base_id: 'kb-1',
    knowledge_base_name: 'HR Policies',
    source_type: 'url',
    content_type: 'webpage',
    title: 'Business Trips',
    section: 'Deadlines',
    uri: 'https://wiki.acme.ru/hr/trips',
    source_url: 'https://wiki.acme.ru/hr/trips',
    ...overrides
  }
}

describe('atlasChatRag & atlasRagContext', () => {
  beforeEach(() => {
    MockApplicationUtils.resetServices()
  })

  afterEach(() => {
    MockApplicationUtils.resetServices()
  })

  it('formats numbered context and preserves citation metadata within 128K budget', () => {
    const budget = resolveAtlasRagCharBudget({ contextWindow: 131_072, maxOutputTokens: 32_768 })
    expect(budget).toBe(32_000)

    const longBody = 'A'.repeat(18_350)
    const result = buildAtlasRagContext(
      [
        makeChunk({ text: longBody, source_id: 's1' }),
        makeChunk({
          text: 'Second chunk exceeding budget',
          source_id: 's2',
          source_type: 'file',
          source_url: null,
          uri: 'handbook.pdf',
          title: 'Employee Handbook',
          section: null
        }),
        makeChunk({
          text: 'Third chunk that should be truncated out by budget',
          source_id: 's3'
        })
      ],
      { maxChars: 18_500 }
    )

    expect(result.includedChunks).toBe(1)
    expect(result.totalChars).toBeLessThanOrEqual(19_000)
    expect(result.promptSection).toContain(
      '[1] Business Trips — Deadlines (KB: HR Policies, URL: https://wiki.acme.ru/hr/trips)'
    )
    expect(result.citations[0]).toMatchObject({
      index: 1,
      title: 'Business Trips',
      section: 'Deadlines',
      knowledgeBaseName: 'HR Policies',
      sourceType: 'url',
      sourceUrl: 'https://wiki.acme.ru/hr/trips',
      score: 0.91
    })
    expect(result.reference).toMatchObject({
      category: ReferenceCategory.CITATION,
      citationType: CitationType.KNOWLEDGE
    })
  })

  it('retrieves Atlas chunks for scoped knowledge bases and injects citation metadata onto text-end chunks', async () => {
    const retrieve = vi.fn(async () => ({
      results: [makeChunk()],
      count: 1,
      latency_ms: 42,
      mode: 'quality',
      cache_hit: false
    }))
    MockApplicationUtils.setService('AtlasKnowledgeService', { retrieve })

    const messages: UIMessage[] = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'How do I book a business trip?' }] }
    ]
    const model = { id: 'dialogist::qwen-3.8-27b', contextWindow: 131_072 } as unknown as Model

    const rag = await resolveAtlasChatRag({
      requestKnowledgeBaseIds: ['kb-1'],
      messages,
      model
    })

    expect(retrieve).toHaveBeenCalledWith({
      query: 'How do I book a business trip?',
      knowledgeBaseIds: ['kb-1'],
      mode: 'quality',
      topK: 8
    })
    expect(rag?.systemAppendix).toContain('[1] Business Trips')
    expect(rag?.citations).toHaveLength(1)

    const sourceStream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'text-start', id: 't1' })
        controller.enqueue({ type: 'text-delta', id: 't1', delta: 'Apply 5 days ahead [1].' })
        controller.enqueue({ type: 'text-end', id: 't1' })
        controller.close()
      }
    })

    const wrapped = withAtlasCitationMetadata(sourceStream, rag!.reference)
    const chunks: UIMessageChunk[] = []
    const reader = wrapped.getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
    }

    const textEnd = chunks.find((c) => c.type === 'text-end') as Extract<UIMessageChunk, { type: 'text-end' }>
    expect(textEnd.providerMetadata?.cherry).toMatchObject({
      references: [rag!.reference]
    })
  })
})
