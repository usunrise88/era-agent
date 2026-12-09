/**
 * Derived from Aas-ee/open-webSearch `src/engines/brave/brave.ts` (Apache-2.0).
 */
import axios from 'axios'
import * as cheerio from 'cheerio'

import { buildAxiosRequestOptions } from '../httpRequest'
import { EngineBlockedError } from '../searchPacing'
import type { OpenWebSearchItem, OpenWebSearchRequestContext } from '../types'

const DEFAULT_TIMEOUT_MS = 15_000

export function parseBraveSearchHtml(html: string, limit: number): OpenWebSearchItem[] {
  const $ = cheerio.load(html)
  const results: OpenWebSearchItem[] = []
  const seenUrls = new Set<string>()

  $('#results .snippet').each((_, element) => {
    if (results.length >= limit) return false

    const resultElement = $(element)
    const content = resultElement.find('.result-content').first()
    const mainLink = (content.length > 0 ? content : resultElement).find('a[href]').first()
    const url = mainLink.attr('href')?.trim()
    const title =
      mainLink.find('.search-snippet-title').text().trim() ||
      resultElement.find('.title').first().text().trim() ||
      mainLink.text().trim()
    const description =
      (content.length > 0 ? content : resultElement)
        .find('.generic-snippet, .snippet-description')
        .first()
        .text()
        .trim() || ''
    const source = mainLink.find('.site-name-wrapper').first().text().trim() || ''

    if (!title || !url || (!url.startsWith('http://') && !url.startsWith('https://')) || seenUrls.has(url)) {
      return
    }

    seenUrls.add(url)
    results.push({
      title,
      url,
      description,
      source,
      engine: 'brave'
    })
    return
  })

  return results
}

export async function searchBrave(
  query: string,
  limit: number,
  context: OpenWebSearchRequestContext = {}
): Promise<OpenWebSearchItem[]> {
  const allResults: OpenWebSearchItem[] = []
  const seenUrls = new Set<string>()
  const requestOptions = buildAxiosRequestOptions({
    trustedStaticHost: true,
    signal: context.signal,
    fakeIpCidrs: context.fakeIpCidrs,
    timeout: context.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'
    }
  })

  const encodedQuery = encodeURIComponent(query)
  const maxPages = Math.max(1, Math.min(3, Math.ceil(limit / 10)))

  for (let page = 0; page < maxPages && allResults.length < limit; page += 1) {
    context.signal?.throwIfAborted()
    const response = await axios.get<string>(
      `https://search.brave.com/search?q=${encodedQuery}&source=web&offset=${page}`,
      requestOptions
    )

    const html = String(response.data || '')
    const pageResults = parseBraveSearchHtml(html, limit - allResults.length)
    if (allResults.length === 0 && pageResults.length === 0 && html.includes('href="/go/v1/')) {
      throw new EngineBlockedError(
        'Brave returned only encrypted result links, which cannot be read without its page scripts'
      )
    }
    let added = 0
    for (const item of pageResults) {
      if (seenUrls.has(item.url)) continue
      seenUrls.add(item.url)
      allResults.push(item)
      added += 1
    }

    if (added === 0) {
      break
    }
  }

  return allResults.slice(0, limit)
}
