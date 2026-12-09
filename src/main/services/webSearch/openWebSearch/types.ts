/**
 * Derived from Aas-ee/open-webSearch (Apache-2.0), adapted for pure-HTTP execution.
 */
import type { SearchPacingConfig } from './searchPacing'

export const SUPPORTED_OPEN_WEBSEARCH_ENGINES = [
  'bing',
  'duckduckgo',
  'brave',
  'startpage',
  'exa',
  'hackernews'
] as const

export type OpenWebSearchEngine = (typeof SUPPORTED_OPEN_WEBSEARCH_ENGINES)[number]

/** Brave is left out: it serves result links only its page scripts can decode, so it never yields results. */
export const DEFAULT_OPEN_WEBSEARCH_ENGINES: readonly OpenWebSearchEngine[] = ['bing', 'duckduckgo']

/** `code` on the error for a URL the site itself answers with 404/410; it survives the process boundary. */
export const OPEN_WEBSEARCH_PAGE_NOT_FOUND_CODE = 'OPEN_WEBSEARCH_PAGE_NOT_FOUND'
/** `code` on the error for a search every engine refused or was resting from; it survives the process boundary. */
export const OPEN_WEBSEARCH_BLOCKED_CODE = 'OPEN_WEBSEARCH_BLOCKED'

export interface OpenWebSearchItem {
  title: string
  url: string
  description: string
  source: string
  engine: string
}

export interface OpenWebSearchFailure {
  engine: string
  code: 'engine_error' | 'unsupported_engine' | 'empty_results' | 'blocked' | 'resting'
  message: string
}

export interface OpenWebSearchRequestContext {
  proxyUrl?: string
  signal?: AbortSignal
  timeoutMs?: number
  fakeIpCidrs?: readonly string[]
}

export interface OpenWebSearchExecutionInput {
  query: string
  engines?: readonly string[]
  limit: number
  timeoutMs?: number
  fakeIpCidrs?: readonly string[]
  pacing?: SearchPacingConfig
}

export interface OpenWebSearchExecutionResult {
  query: string
  enginesTried: string[]
  totalResults: number
  results: OpenWebSearchItem[]
  partialFailures: OpenWebSearchFailure[]
  /** How long the search waited for the pace limit before it started. */
  delayedMs: number
}

export interface OpenWebFetchRequestInput {
  url: string
  maxChars?: number
  readability?: boolean
  proxyUrl?: string
  timeoutMs?: number
  fakeIpCidrs?: readonly string[]
}

export interface OpenWebFetchResult {
  url: string
  finalUrl: string
  contentType: string
  title: string
  retrievalMethod: 'request' | 'github-raw'
  truncated: boolean
  content: string
  readabilityApplied?: boolean
}
