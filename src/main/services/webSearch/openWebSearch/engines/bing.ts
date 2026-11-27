/**
 * Derived from Aas-ee/open-webSearch `src/engines/bing/bing.ts` (Apache-2.0).
 * Pure-HTTP implementation only (Playwright and koffi paths removed).
 */
import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios'
import * as cheerio from 'cheerio'

import { buildAxiosRequestOptions } from '../httpRequest'
import type { OpenWebSearchItem, OpenWebSearchRequestContext } from '../types'
import { parseBingSearchResults } from './bingParser'

const BING_BASE_URL = 'https://www.bing.com/search'
const BING_REGIONAL_HOSTS = new Set(['www.bing.com', 'cn.bing.com'])
const BING_MAX_REGIONAL_REDIRECTS = 2
const DEFAULT_TIMEOUT_MS = 15_000

const BING_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
  'Upgrade-Insecure-Requests': '1'
}

const BOT_DETECTION_KEYWORDS = [
  'captcha',
  'verification',
  'verify you are human',
  'access denied',
  'blocked',
  'rate limit',
  'too many requests'
]

type BingHttpGet = (url: string, options: AxiosRequestConfig) => Promise<AxiosResponse>
let bingHttpGet: BingHttpGet = (url, options) => axios.get(url, options)

export function __setBingHttpGetForTests(impl?: BingHttpGet): void {
  bingHttpGet = impl ?? ((url, options) => axios.get(url, options))
}

function buildBingSearchUrl(query: string, pageNumber: number): string {
  const url = new URL(BING_BASE_URL)
  url.searchParams.set('q', query)
  url.searchParams.set('first', String(1 + pageNumber * 10))
  return url.toString()
}

function analyzeBlockedPage(html: string): {
  blocked: boolean
  hasResults: boolean
  detectedKeywords: string[]
  title: string
} {
  const normalized = html.toLowerCase()
  const $ = cheerio.load(html)
  const title = $('title').first().text().trim().toLowerCase()
  const detectedKeywords = BOT_DETECTION_KEYWORDS.filter((keyword) => normalized.includes(keyword))
  const hasStructuredResults = $('#b_results .b_algo, #b_results li.b_algo, .b_algo, .b_ans').length > 0
  const hasParsedResults = parseBingSearchResults(html, 1).length > 0
  const hasResults = hasStructuredResults || hasParsedResults
  const hasCaptchaUi =
    $(
      [
        'iframe[src*="captcha"]',
        '[id*="captcha"]',
        '[class*="captcha"]',
        'form[action*="validate"]',
        'input[name*="captcha"]',
        '#b_captcha',
        '.b_captcha'
      ].join(',')
    ).length > 0
  const hasStrongTitleSignal = ['captcha', 'verify you are human', 'access denied', 'too many requests'].some(
    (keyword) => title.includes(keyword)
  )
  const blocked = !hasResults && (hasCaptchaUi || hasStrongTitleSignal || detectedKeywords.length >= 2)

  return { blocked, hasResults, detectedKeywords, title }
}

function resolveBingRegionalRedirect(currentUrl: string, location: unknown): string {
  if (typeof location !== 'string' || !location.trim()) {
    throw new Error('Bing returned a redirect without a Location header')
  }

  const redirectUrl = new URL(location, currentUrl)
  const hostname = redirectUrl.hostname.toLowerCase()
  if (
    redirectUrl.protocol !== 'https:' ||
    (redirectUrl.port && redirectUrl.port !== '443') ||
    redirectUrl.username ||
    redirectUrl.password ||
    !BING_REGIONAL_HOSTS.has(hostname)
  ) {
    throw new Error(`Bing redirected to an unsupported target: ${redirectUrl.toString()}`)
  }

  return redirectUrl.toString()
}

async function requestBingSearchPage(initialUrl: string, context: OpenWebSearchRequestContext): Promise<AxiosResponse> {
  let currentUrl = initialUrl
  const options = buildAxiosRequestOptions({
    trustedStaticHost: true,
    proxyUrl: context.proxyUrl,
    signal: context.signal,
    fakeIpCidrs: context.fakeIpCidrs,
    headers: BING_HEADERS,
    timeout: context.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    validateStatus: (status) => status >= 200 && status < 400
  })

  for (let redirectCount = 0; redirectCount <= BING_MAX_REGIONAL_REDIRECTS; redirectCount += 1) {
    const response = await bingHttpGet(currentUrl, options)
    if (response.status < 300 || response.status >= 400) {
      return response
    }

    if (redirectCount === BING_MAX_REGIONAL_REDIRECTS) {
      throw new Error(`Bing exceeded the regional redirect limit (${BING_MAX_REGIONAL_REDIRECTS})`)
    }

    currentUrl = resolveBingRegionalRedirect(currentUrl, response.headers?.location)
  }

  throw new Error('Bing request did not produce a final response')
}

export async function searchBing(
  query: string,
  limit: number,
  context: OpenWebSearchRequestContext = {}
): Promise<OpenWebSearchItem[]> {
  const allResults: OpenWebSearchItem[] = []
  const seenUrls = new Set<string>()
  const maxPages = Math.max(1, Math.min(3, Math.ceil(limit / 10)))

  for (let pageNumber = 0; pageNumber < maxPages && allResults.length < limit; pageNumber += 1) {
    context.signal?.throwIfAborted()
    const response = await requestBingSearchPage(buildBingSearchUrl(query, pageNumber), context)
    const html = String(response.data || '')

    const pageState = analyzeBlockedPage(html)
    if (pageState.blocked) {
      throw new Error(
        `Bing returned a verification or anti-bot page (title: ${pageState.title || 'unknown'}, keywords: ${pageState.detectedKeywords.join(', ') || 'none'})`
      )
    }

    const pageResults = parseBingSearchResults(html, limit - allResults.length)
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
