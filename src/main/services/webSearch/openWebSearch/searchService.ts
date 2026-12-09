/**
 * Derived from Aas-ee/open-webSearch `src/core/search/searchService.ts` and `searchEngines.ts` (Apache-2.0).
 * Implements sequential fallback across pure-HTTP engines when an engine errors or returns zero results.
 */
import { searchBing } from './engines/bing'
import { searchBrave } from './engines/brave'
import { searchDuckDuckGo } from './engines/duckduckgo'
import { searchExa } from './engines/exa'
import { searchHackerNews } from './engines/hackernews'
import { searchStartpage } from './engines/startpage'
import { createSearchPacing, DEFAULT_SEARCH_PACING, isEngineBlocked, type SearchPacing } from './searchPacing'
import {
  DEFAULT_OPEN_WEBSEARCH_ENGINES,
  OPEN_WEBSEARCH_BLOCKED_CODE,
  type OpenWebSearchEngine,
  type OpenWebSearchExecutionInput,
  type OpenWebSearchExecutionResult,
  type OpenWebSearchFailure,
  type OpenWebSearchItem,
  type OpenWebSearchRequestContext
} from './types'
import { isPublicHttpUrl } from './urlSafety'

export type SearchEngineExecutor = (
  query: string,
  limit: number,
  context?: OpenWebSearchRequestContext
) => Promise<OpenWebSearchItem[]>

export type SearchEngineExecutorMap = Partial<Record<string, SearchEngineExecutor>>

export function normalizeEngineName(engine: string): string {
  const cleaned = engine.trim().toLowerCase()
  const compact = cleaned.replace(/[\s._-]+/g, '')

  switch (compact) {
    case 'bing':
      return 'bing'
    case 'duckduckgo':
    case 'ddg':
      return 'duckduckgo'
    case 'brave':
      return 'brave'
    case 'startpage':
      return 'startpage'
    case 'exa':
      return 'exa'
    case 'hackernews':
    case 'hn':
      return 'hackernews'
    default:
      return cleaned
  }
}

export function resolveEnginesList(requested?: readonly string[]): string[] {
  const source = requested && requested.length > 0 ? requested : DEFAULT_OPEN_WEBSEARCH_ENGINES
  const seen = new Set<string>()
  const normalized: string[] = []

  for (const raw of source) {
    const engine = normalizeEngineName(raw)
    if (!engine || seen.has(engine)) continue
    seen.add(engine)
    normalized.push(engine)
  }

  return normalized.length > 0 ? normalized : [...DEFAULT_OPEN_WEBSEARCH_ENGINES]
}

export function normalizeSearchItem(item: OpenWebSearchItem): OpenWebSearchItem | null {
  const url = item.url.trim()
  if (!isPublicHttpUrl(url)) {
    return null
  }

  const title = item.title.replace(/\s+/g, ' ').trim()
  const description = item.description.replace(/\s+/g, ' ').trim()
  let source = item.source.replace(/\s+/g, ' ').trim()
  if (!source) {
    try {
      source = new URL(url).hostname
    } catch {
      source = ''
    }
  }

  return {
    title: title || source || url,
    url,
    description,
    source,
    engine: item.engine
  }
}

export const DEFAULT_ENGINE_EXECUTORS: Readonly<Record<OpenWebSearchEngine, SearchEngineExecutor>> = {
  bing: searchBing,
  duckduckgo: searchDuckDuckGo,
  brave: searchBrave,
  startpage: searchStartpage,
  exa: searchExa,
  hackernews: searchHackerNews
}

export function createOpenWebSearchService(
  engineMap: SearchEngineExecutorMap = DEFAULT_ENGINE_EXECUTORS,
  pacing: SearchPacing = createSearchPacing()
) {
  async function searchEngines(
    cleanQuery: string,
    input: OpenWebSearchExecutionInput,
    context: OpenWebSearchRequestContext,
    delayedMs: number
  ): Promise<OpenWebSearchExecutionResult> {
    const limit = Math.max(1, Math.min(50, Math.floor(input.limit || 5)))
    const engines = resolveEnginesList(input.engines)
    const requestContext: OpenWebSearchRequestContext = {
      signal: context.signal,
      timeoutMs: input.timeoutMs ?? context.timeoutMs,
      fakeIpCidrs: input.fakeIpCidrs ?? context.fakeIpCidrs
    }

    const collected: OpenWebSearchItem[] = []
    const seenUrls = new Set<string>()
    const partialFailures: OpenWebSearchFailure[] = []
    const enginesTried: string[] = []

    for (const engine of engines) {
      requestContext.signal?.throwIfAborted()
      enginesTried.push(engine)

      const executor = engineMap[engine]
      if (!executor) {
        partialFailures.push({
          engine,
          code: 'unsupported_engine',
          message: `Unsupported search engine: ${engine}`
        })
        continue
      }

      const restLeft = pacing.restLeft(engine)
      if (restLeft > 0) {
        partialFailures.push({
          engine,
          code: 'resting',
          message: `Search engine ${engine} is resting for ${Math.ceil(restLeft / 1000)} s after it blocked requests`
        })
        continue
      }

      try {
        const remaining = limit - collected.length
        const rawResults = await executor(cleanQuery, remaining, requestContext)
        let addedCount = 0

        for (const rawItem of rawResults) {
          const normalized = normalizeSearchItem(rawItem)
          if (!normalized || seenUrls.has(normalized.url)) {
            continue
          }
          seenUrls.add(normalized.url)
          collected.push(normalized)
          addedCount += 1
          if (collected.length >= limit) {
            break
          }
        }

        if (addedCount === 0) {
          partialFailures.push({
            engine,
            code: 'empty_results',
            message: `Search engine ${engine} returned no usable results`
          })
        } else {
          pacing.worked(engine)
        }

        if (collected.length >= limit) {
          break
        }
      } catch (error) {
        if (requestContext.signal?.aborted) {
          throw error
        }
        const blocked = isEngineBlocked(error)
        if (blocked) pacing.blocked(engine)
        partialFailures.push({
          engine,
          code: blocked ? 'blocked' : 'engine_error',
          message: error instanceof Error ? error.message : String(error)
        })
      }
    }

    if (collected.length === 0 && partialFailures.length > 0) {
      const details = partialFailures.map((failure) => `${failure.engine}: ${failure.message}`).join('; ')
      const refused = partialFailures.every((failure) => failure.code === 'blocked' || failure.code === 'resting')
      throw Object.assign(new Error(`All Open WebSearch engines failed or returned empty results (${details})`), {
        ...(refused && { code: OPEN_WEBSEARCH_BLOCKED_CODE })
      })
    }

    return {
      query: cleanQuery,
      enginesTried,
      totalResults: collected.length,
      results: collected,
      partialFailures,
      delayedMs
    }
  }

  return {
    async execute(
      input: OpenWebSearchExecutionInput,
      context: OpenWebSearchRequestContext = {}
    ): Promise<OpenWebSearchExecutionResult> {
      const cleanQuery = input.query.trim()
      if (!cleanQuery) {
        throw new Error('Query string cannot be empty')
      }
      return pacing.run(input.pacing ?? DEFAULT_SEARCH_PACING, context.signal, (delayedMs) =>
        searchEngines(cleanQuery, input, context, delayedMs)
      )
    }
  }
}

export const defaultOpenWebSearchService = createOpenWebSearchService()
