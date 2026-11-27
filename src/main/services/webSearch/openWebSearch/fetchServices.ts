/**
 * Derived from Aas-ee/open-webSearch `src/core/fetch/fetchServices.ts` (Apache-2.0).
 */
import { fetchWebContent } from './engines/fetchWebContent'
import { fetchGithubReadme } from './engines/github'
import { validateGithubRepositoryUrl, validatePublicWebUrl } from './targetValidation'
import type { OpenWebFetchRequestInput, OpenWebFetchResult, OpenWebSearchRequestContext } from './types'

export type WebFetcher = (
  url: string,
  maxChars?: number,
  options?: { readability?: boolean } & OpenWebSearchRequestContext
) => Promise<OpenWebFetchResult>

export type GithubReadmeFetcher = (url: string, context?: OpenWebSearchRequestContext) => Promise<string | null>

export function createOpenWebFetchService(
  webFetcher: WebFetcher = fetchWebContent,
  githubFetcher: GithubReadmeFetcher = fetchGithubReadme
) {
  return {
    async execute(
      input: OpenWebFetchRequestInput,
      context: OpenWebSearchRequestContext = {}
    ): Promise<OpenWebFetchResult> {
      const trimmedUrl = input.url.trim()
      if (!validatePublicWebUrl(trimmedUrl)) {
        throw new Error(`Invalid or disallowed URL: ${trimmedUrl}`)
      }

      const requestContext: OpenWebSearchRequestContext = {
        proxyUrl: input.proxyUrl ?? context.proxyUrl,
        signal: context.signal,
        timeoutMs: input.timeoutMs ?? context.timeoutMs,
        fakeIpCidrs: input.fakeIpCidrs ?? context.fakeIpCidrs
      }

      if (validateGithubRepositoryUrl(trimmedUrl)) {
        const readme = await githubFetcher(trimmedUrl, requestContext)
        if (readme) {
          const maxChars = Math.max(1_000, Math.min(200_000, input.maxChars ?? 30_000))
          const truncated = readme.length > maxChars
          const content = truncated
            ? `${readme.slice(0, maxChars)}\n\n[...truncated ${readme.length - maxChars} characters]`
            : readme
          const parsed = new URL(trimmedUrl)
          return {
            url: trimmedUrl,
            finalUrl: trimmedUrl,
            contentType: 'text/markdown; charset=utf-8',
            title: parsed.pathname.replace(/^\/+|\/+$/g, '') || parsed.hostname,
            retrievalMethod: 'github-raw',
            truncated,
            content
          }
        }
      }

      return webFetcher(trimmedUrl, input.maxChars, {
        readability: input.readability ?? true,
        ...requestContext
      })
    }
  }
}

export const defaultOpenWebFetchService = createOpenWebFetchService()
