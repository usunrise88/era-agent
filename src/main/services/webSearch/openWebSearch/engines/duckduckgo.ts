/**
 * Derived from Aas-ee/open-webSearch `src/engines/duckduckgo/searchDuckDuckGo.ts` (Apache-2.0).
 */
import axios from 'axios'
import * as cheerio from 'cheerio'

import { buildAxiosRequestOptions } from '../httpRequest'
import { EngineBlockedError } from '../searchPacing'
import type { OpenWebSearchItem, OpenWebSearchRequestContext } from '../types'

const DEFAULT_TIMEOUT_MS = 15_000

export function isTrustedDuckDuckGoPreloadUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'links.duckduckgo.com' &&
      (parsed.port === '' || parsed.port === '443') &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.pathname === '/d.js'
    )
  } catch {
    return false
  }
}

function decodeDuckDuckGoHref(href: string): string {
  try {
    const normalized = href.startsWith('//') ? `https:${href}` : href
    const parsed = new URL(normalized)
    if (!parsed.pathname.includes('/l/')) {
      return normalized
    }
    const target = parsed.searchParams.get('uddg')
    if (target && (target.startsWith('http://') || target.startsWith('https://'))) {
      return target
    }
    return normalized
  } catch {
    return href
  }
}

export function parseDuckDuckGoHtml(html: string, maxResults: number): OpenWebSearchItem[] {
  const $ = cheerio.load(html)
  const items = $('div.result')
  const results: OpenWebSearchItem[] = []

  items.each((_, el) => {
    if (results.length >= maxResults) return false

    const node = $(el)
    if (node.hasClass('result--ad')) return

    const titleEl = node.find('a.result__a')
    const snippetEl = node.find('.result__snippet')
    const sourceEl = node.find('.result__url')

    const title = titleEl.text().trim()
    const rawHref = titleEl.attr('href') || ''
    if (!title || !rawHref || rawHref.includes('y.js')) return

    const url = decodeDuckDuckGoHref(rawHref)
    if (!url.startsWith('http://') && !url.startsWith('https://')) return

    results.push({
      title,
      url,
      description: snippetEl.text().trim(),
      source: sourceEl.text().trim(),
      engine: 'duckduckgo'
    })
    return
  })

  return results
}

async function searchDuckDuckGoPreloadUrl(
  query: string,
  maxResults: number,
  context: OpenWebSearchRequestContext
): Promise<OpenWebSearchItem[]> {
  const results: OpenWebSearchItem[] = []
  let offset = 0

  const requestOptions = buildAxiosRequestOptions({
    trustedStaticHost: true,
    signal: context.signal,
    fakeIpCidrs: context.fakeIpCidrs,
    timeout: context.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: 'https://duckduckgo.com/',
      'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'
    }
  })

  const searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}&t=h_&ia=web`
  const response = await axios.get<string>(searchUrl, requestOptions)
  const html = String(response.data || '')

  let basePreloadUrl = ''
  const $ = cheerio.load(html)
  $('link[rel="preload"]').each((_, el) => {
    const href = $(el).attr('href')
    if (href && isTrustedDuckDuckGoPreloadUrl(href)) {
      basePreloadUrl = href
      return false
    }
    return
  })

  if (!basePreloadUrl) {
    $('#deep_preload_script').each((_, el) => {
      const src = $(el).attr('src')
      if (src && isTrustedDuckDuckGoPreloadUrl(src)) {
        basePreloadUrl = src
        return false
      }
      return
    })
  }

  if (!basePreloadUrl) {
    const urlMatch = html.match(/https:\/\/links\.duckduckgo\.com\/d\.js\?[^"']+/i)
    if (urlMatch && isTrustedDuckDuckGoPreloadUrl(urlMatch[0])) {
      basePreloadUrl = urlMatch[0]
    }
  }

  if (!basePreloadUrl) {
    return []
  }

  const preloadUrlObj = new URL(basePreloadUrl)
  let hasMoreResults = true

  while (results.length < maxResults && hasMoreResults) {
    context.signal?.throwIfAborted()
    preloadUrlObj.searchParams.set('s', offset.toString())

    const dataResponse = await axios.get<string>(preloadUrlObj.toString(), {
      ...requestOptions,
      headers: {
        ...requestOptions.headers,
        Accept: '*/*',
        Referer: 'https://duckduckgo.com/'
      }
    })

    const jsonpMatch = String(dataResponse.data || '').match(/DDG\.pageLayout\.load\('d',\s*(\[.*?\])\s*\);/s)
    if (!jsonpMatch?.[1]) {
      break
    }

    const jsonData = JSON.parse(jsonpMatch[1]) as Array<{
      n?: unknown
      t?: string
      u?: string
      a?: string
      i?: string
      sn?: string
    }>

    if (jsonData.length === 0) {
      break
    }

    let validInPage = 0
    for (const item of jsonData) {
      if (item.n) continue
      validInPage += 1
      if (results.length >= maxResults) continue
      if (item.u && item.t) {
        results.push({
          title: item.t,
          url: item.u,
          description: item.a || '',
          source: item.i || item.sn || '',
          engine: 'duckduckgo'
        })
      }
    }

    if (validInPage === 0) {
      hasMoreResults = false
    } else {
      offset += validInPage
    }
  }

  return results.slice(0, maxResults)
}

async function searchDuckDuckGoHtml(
  query: string,
  maxResults: number,
  context: OpenWebSearchRequestContext
): Promise<OpenWebSearchItem[]> {
  const requestUrl = 'https://html.duckduckgo.com/html/'
  const requestOptions = buildAxiosRequestOptions({
    trustedStaticHost: true,
    signal: context.signal,
    fakeIpCidrs: context.fakeIpCidrs,
    timeout: context.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    }
  })

  const response = await axios.post<string>(requestUrl, new URLSearchParams({ q: query }).toString(), requestOptions)
  const html = String(response.data || '')
  if (response.status === 202 || html.includes('anomaly-modal') || html.includes('anomaly.js')) {
    throw new EngineBlockedError('DuckDuckGo returned a bot-detection challenge page')
  }

  return parseDuckDuckGoHtml(html, maxResults)
}

export async function searchDuckDuckGo(
  query: string,
  limit: number,
  context: OpenWebSearchRequestContext = {}
): Promise<OpenWebSearchItem[]> {
  try {
    const preloadResults = await searchDuckDuckGoPreloadUrl(query, limit, context)
    if (preloadResults.length > 0) {
      return preloadResults
    }
  } catch (error) {
    if (context.signal?.aborted) {
      throw error
    }
  }

  return searchDuckDuckGoHtml(query, limit, context)
}
