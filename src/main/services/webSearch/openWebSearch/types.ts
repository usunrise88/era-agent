/**
 * Derived from Aas-ee/open-webSearch (Apache-2.0), adapted for pure-HTTP execution.
 */

export const SUPPORTED_OPEN_WEBSEARCH_ENGINES = [
  'bing',
  'duckduckgo',
  'brave',
  'startpage',
  'exa',
  'hackernews'
] as const

export type OpenWebSearchEngine = (typeof SUPPORTED_OPEN_WEBSEARCH_ENGINES)[number]

export const DEFAULT_OPEN_WEBSEARCH_ENGINES: readonly OpenWebSearchEngine[] = ['bing', 'duckduckgo', 'brave']

export interface OpenWebSearchItem {
  title: string
  url: string
  description: string
  source: string
  engine: string
}

export interface OpenWebSearchFailure {
  engine: string
  code: 'engine_error' | 'unsupported_engine' | 'empty_results'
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
  proxyUrl?: string
  timeoutMs?: number
  fakeIpCidrs?: readonly string[]
}

export interface OpenWebSearchExecutionResult {
  query: string
  enginesTried: string[]
  totalResults: number
  results: OpenWebSearchItem[]
  partialFailures: OpenWebSearchFailure[]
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
