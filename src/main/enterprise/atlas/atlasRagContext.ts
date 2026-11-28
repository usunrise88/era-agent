import { DIALOGIST_DEFAULT_CONTEXT_WINDOW, DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS } from '@shared/data/presets/dialogist'
import { CitationType, type KnowledgeCitationReference, ReferenceCategory } from '@shared/data/types/message'
import type { AtlasCitation, AtlasRetrievedChunk } from '@shared/ipc/schemas/atlas'

const RAG_INPUT_SHARE = 0.25
const CHARS_PER_TOKEN_ESTIMATE = 3
const MIN_RAG_CHAR_BUDGET = 4_000
const MAX_RAG_CHAR_BUDGET = 32_000
const SNIPPET_PREVIEW_MAX_CHARS = 300

export interface BuildAtlasRagContextOptions {
  contextWindow?: number
  maxOutputTokens?: number
  maxChars?: number
}

export interface AtlasRagContextResult {
  promptSection: string
  citations: AtlasCitation[]
  reference: KnowledgeCitationReference | null
  includedChunks: number
  totalChars: number
}

/**
 * Compute a safe character budget for Atlas RAG fragments so they fit comfortably
 * alongside system instructions, conversation history, and output reservation
 * inside a 128K (or model-specific) context window.
 */
export function resolveAtlasRagCharBudget(options: BuildAtlasRagContextOptions = {}): number {
  if (typeof options.maxChars === 'number' && Number.isFinite(options.maxChars) && options.maxChars > 0) {
    return Math.floor(options.maxChars)
  }

  const contextWindow = options.contextWindow ?? DIALOGIST_DEFAULT_CONTEXT_WINDOW
  const maxOutputTokens = Math.min(
    options.maxOutputTokens ?? DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS,
    Math.floor(contextWindow * 0.5)
  )
  const inputRoomTokens = Math.max(8_192, contextWindow - maxOutputTokens)
  const computedChars = Math.floor(inputRoomTokens * RAG_INPUT_SHARE * CHARS_PER_TOKEN_ESTIMATE)
  return Math.max(MIN_RAG_CHAR_BUDGET, Math.min(MAX_RAG_CHAR_BUDGET, computedChars))
}

function resolveChunkTitle(chunk: AtlasRetrievedChunk): string {
  const title = chunk.title?.trim()
  if (title) return title
  const uri = chunk.uri?.trim()
  if (uri) return uri
  return 'Atlas Source'
}

function resolveSafeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null
  const trimmed = rawUrl.trim()
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return null
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : null
  } catch {
    return null
  }
}

function toSnippet(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= SNIPPET_PREVIEW_MAX_CHARS) return trimmed
  return `${trimmed.slice(0, SNIPPET_PREVIEW_MAX_CHARS)}…`
}

/**
 * Format retrieved Atlas chunks into a compact, numbered context block within the
 * 128K character budget and derive structured citation metadata for UI rendering.
 */
export function buildAtlasRagContext(
  chunks: readonly AtlasRetrievedChunk[],
  options: BuildAtlasRagContextOptions = {}
): AtlasRagContextResult {
  if (chunks.length === 0) {
    return {
      promptSection: '',
      citations: [],
      reference: null,
      includedChunks: 0,
      totalChars: 0
    }
  }

  const charBudget = resolveAtlasRagCharBudget(options)
  const header =
    'Use the following fragments from the corporate Atlas knowledge bases as the primary source of facts.\n' +
    'Cite supporting sources inline in the format [1], [2]. If the answer is not present in the fragments, state that clearly.'

  const blocks: string[] = [header]
  const citations: AtlasCitation[] = []
  let usedChars = header.length

  for (const chunk of chunks) {
    const index = citations.length + 1
    const title = resolveChunkTitle(chunk)
    const section = chunk.section?.trim() || null
    const kbName = chunk.knowledge_base_name?.trim() || null
    const sourceUrl = resolveSafeHttpUrl(chunk.source_url ?? chunk.uri)
    const sourceType = chunk.source_type?.trim() || null
    const uri = chunk.uri?.trim() || null

    const headerParts = [section ? `${title} — ${section}` : title]
    const metaParts: string[] = []
    if (kbName) metaParts.push(`KB: ${kbName}`)
    if (sourceUrl) metaParts.push(`URL: ${sourceUrl}`)
    const metaSuffix = metaParts.length > 0 ? ` (${metaParts.join(', ')})` : ''
    const chunkHeader = `[${index}] ${headerParts[0]}${metaSuffix}`
    const rawBody = chunk.text.trim()

    const separatorLen = 2
    const remainingBudget = charBudget - usedChars - separatorLen - chunkHeader.length - 1

    if (citations.length > 0 && remainingBudget < 120) {
      break
    }

    const effectiveBodyBudget = Math.max(200, remainingBudget)
    const body =
      rawBody.length > effectiveBodyBudget ? `${rawBody.slice(0, Math.max(0, effectiveBodyBudget - 1))}…` : rawBody
    const block = `${chunkHeader}\n${body}`

    blocks.push(block)
    usedChars += separatorLen + block.length

    citations.push({
      index,
      title,
      section,
      knowledgeBaseId: chunk.knowledge_base_id || null,
      knowledgeBaseName: kbName,
      sourceId: chunk.source_id || null,
      sourceType,
      sourceUrl,
      uri,
      score: chunk.score,
      snippet: toSnippet(rawBody)
    })

    if (usedChars >= charBudget) {
      break
    }
  }

  const promptSection = blocks.join('\n\n')
  const reference: KnowledgeCitationReference | null =
    citations.length > 0
      ? {
          category: ReferenceCategory.CITATION,
          citationType: CitationType.KNOWLEDGE,
          content: citations.map((citation) => ({
            id: citation.index,
            content: citation.snippet,
            sourceUrl: citation.sourceUrl ?? citation.uri ?? citation.title,
            type: citation.sourceType ?? 'atlas',
            metadata: {
              title: citation.title,
              section: citation.section,
              knowledgeBaseId: citation.knowledgeBaseId,
              knowledgeBaseName: citation.knowledgeBaseName,
              sourceId: citation.sourceId,
              sourceType: citation.sourceType,
              sourceUrl: citation.sourceUrl,
              uri: citation.uri,
              score: citation.score
            }
          }))
        }
      : null

  return {
    promptSection,
    citations,
    reference,
    includedChunks: citations.length,
    totalChars: promptSection.length
  }
}
