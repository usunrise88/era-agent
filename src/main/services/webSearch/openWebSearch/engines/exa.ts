/**
 * Derived from Aas-ee/open-webSearch `src/engines/exa/exa.ts` (Apache-2.0).
 */
import axios from 'axios'

import { buildAxiosRequestOptions } from '../httpRequest'
import type { OpenWebSearchItem, OpenWebSearchRequestContext } from '../types'

interface ExaFastResult {
  id: string
  title: string
  url: string
  publishedDate?: string
  author?: string
  text?: string
}

export async function searchExa(
  query: string,
  limit: number,
  context: OpenWebSearchRequestContext = {}
): Promise<OpenWebSearchItem[]> {
  const requestOptions = buildAxiosRequestOptions({
    trustedStaticHost: true,
    proxyUrl: context.proxyUrl,
    signal: context.signal,
    fakeIpCidrs: context.fakeIpCidrs,
    timeout: context.timeoutMs ?? 15_000,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
      Accept: '*/*',
      'content-type': 'text/plain;charset=UTF-8',
      origin: 'https://exa.ai'
    }
  })

  const payload = {
    numResults: limit,
    query,
    type: 'auto',
    useAutoprompt: true,
    domainFilterType: 'include',
    text: true,
    density: 'compact',
    resolvedSearchType: 'neural',
    moderation: true,
    fastMode: false,
    rerankerType: 'default'
  }

  const response = await axios.post<{ results?: ExaFastResult[] }>(
    'https://exa.ai/search/api/search-fast',
    payload,
    requestOptions
  )

  const apiResults = response.data?.results ?? []
  return apiResults
    .filter((item) => Boolean(item?.url))
    .slice(0, limit)
    .map((item) => {
      let source = ''
      try {
        source = new URL(item.url).hostname
      } catch {
        source = ''
      }
      const meta = `Author: ${item.author || 'N/A'}. Published: ${item.publishedDate ? new Date(item.publishedDate).toISOString().slice(0, 10) : 'N/A'}`
      return {
        title: item.title || source || item.url,
        url: item.url,
        description: item.text?.trim() || meta,
        source,
        engine: 'exa'
      }
    })
}
