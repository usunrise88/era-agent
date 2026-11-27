/**
 * Derived from Aas-ee/open-webSearch `src/engines/startpage/startpage.ts` (Apache-2.0).
 */
import axios from 'axios'
import * as cheerio from 'cheerio'

import { buildAxiosRequestOptions } from '../httpRequest'
import type { OpenWebSearchItem, OpenWebSearchRequestContext } from '../types'

const STARTPAGE_BASE_URL = 'https://www.startpage.com'
const STARTPAGE_SEARCH_URL = `${STARTPAGE_BASE_URL}/sp/search`
const STARTPAGE_SC_TTL_MS = 30 * 60 * 1000
const DEFAULT_PAGE_SIZE = 10
const DEFAULT_TIMEOUT_MS = 15_000

const COMMON_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9,ru;q=0.8'
}

let cachedScCode: string | undefined
let cachedScAt = 0

function isCaptchaPage(html: string): boolean {
  const normalized = html.toLowerCase()
  const $ = cheerio.load(html)
  const title = $('title').first().text().trim().toLowerCase()

  if (normalized.includes('/sp/captcha')) {
    return true
  }

  const hasCaptchaUi =
    $(['form[action*="/sp/captcha"]', 'iframe[src*="captcha"]', '[id*="captcha"]', '[class*="captcha"]'].join(','))
      .length > 0

  const hasVerificationText = ['verify you are human', 'human verification', 'security check'].some(
    (keyword) => normalized.includes(keyword) || title.includes(keyword)
  )

  return hasCaptchaUi || hasVerificationText
}

function extractScCode(html: string): string | undefined {
  const $ = cheerio.load(html)
  return $('form[action="/sp/search"] input[name="sc"]').first().attr('value')?.trim() || undefined
}

function extractInterstitialPayload(html: string): Record<string, string> | undefined {
  const match = html.match(/var data = (\{[\s\S]*?\});/)
  if (!match) {
    return undefined
  }

  try {
    const payload = JSON.parse(match[1]) as Record<string, unknown>
    if (typeof payload?.query !== 'string' || typeof payload?.sgt !== 'string') {
      return undefined
    }

    const data = Object.entries(payload).reduce<Record<string, string>>((acc, [key, value]) => {
      if (typeof value === 'string') {
        acc[key] = value
      }
      return acc
    }, {})

    return Object.keys(data).length > 0 ? data : undefined
  } catch {
    return undefined
  }
}

async function getScCode(context: OpenWebSearchRequestContext): Promise<string> {
  const now = Date.now()
  if (cachedScCode && now - cachedScAt < STARTPAGE_SC_TTL_MS) {
    return cachedScCode
  }

  const response = await axios.get<string>(
    `${STARTPAGE_BASE_URL}/`,
    buildAxiosRequestOptions({
      trustedStaticHost: true,
      proxyUrl: context.proxyUrl,
      signal: context.signal,
      fakeIpCidrs: context.fakeIpCidrs,
      headers: {
        ...COMMON_HEADERS,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      timeout: context.timeoutMs ?? DEFAULT_TIMEOUT_MS
    })
  )

  const html = String(response.data || '')
  if (isCaptchaPage(html)) {
    throw new Error('Startpage returned a verification or anti-bot page while requesting the search token')
  }

  const scCode = extractScCode(html)
  if (!scCode) {
    throw new Error('Failed to extract Startpage search token')
  }

  cachedScCode = scCode
  cachedScAt = now
  return scCode
}

function extractResultsFromHtml(html: string): OpenWebSearchItem[] {
  if (isCaptchaPage(html)) {
    throw new Error('Startpage returned a verification or anti-bot page')
  }

  const $ = cheerio.load(html)
  const results: OpenWebSearchItem[] = []
  const seenUrls = new Set<string>()

  $('a.result-title.result-link[href]').each((_, element) => {
    const link = $(element)
    const url = link.attr('href')?.trim()
    const title = link.find('h2').first().text().replace(/\s+/g, ' ').trim()
    const description = link.nextAll('p.description').first().text().replace(/\s+/g, ' ').trim()

    if (!url || !title || seenUrls.has(url)) {
      return
    }
    seenUrls.add(url)

    let source = ''
    try {
      source = new URL(url).hostname
    } catch {
      source = ''
    }

    results.push({
      title,
      url,
      description,
      source,
      engine: 'startpage'
    })
  })

  return results
}

async function searchStartpagePage(
  query: string,
  page: number,
  context: OpenWebSearchRequestContext
): Promise<OpenWebSearchItem[]> {
  const scCode = await getScCode(context)
  const formData = new URLSearchParams({
    query,
    cat: 'web',
    t: 'device',
    sc: scCode,
    abp: '1',
    abd: '1',
    abe: '1'
  })

  if (page > 1) {
    formData.set('page', String(page))
    formData.set('segment', 'startpage.udog')
  }

  const response = await axios.post<string>(
    STARTPAGE_SEARCH_URL,
    formData.toString(),
    buildAxiosRequestOptions({
      trustedStaticHost: true,
      proxyUrl: context.proxyUrl,
      signal: context.signal,
      fakeIpCidrs: context.fakeIpCidrs,
      headers: {
        ...COMMON_HEADERS,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: STARTPAGE_BASE_URL,
        Referer: `${STARTPAGE_BASE_URL}/`
      },
      timeout: context.timeoutMs ?? DEFAULT_TIMEOUT_MS
    })
  )

  let html = String(response.data || '')
  const interstitialPayload = extractInterstitialPayload(html)
  if (interstitialPayload) {
    const followUpResponse = await axios.post<string>(
      STARTPAGE_SEARCH_URL,
      new URLSearchParams(interstitialPayload).toString(),
      buildAxiosRequestOptions({
        trustedStaticHost: true,
        proxyUrl: context.proxyUrl,
        signal: context.signal,
        fakeIpCidrs: context.fakeIpCidrs,
        headers: {
          ...COMMON_HEADERS,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: STARTPAGE_BASE_URL,
          Referer: STARTPAGE_SEARCH_URL
        },
        timeout: context.timeoutMs ?? DEFAULT_TIMEOUT_MS
      })
    )
    html = String(followUpResponse.data || '')
  }

  return extractResultsFromHtml(html)
}

export async function searchStartpage(
  query: string,
  limit: number,
  context: OpenWebSearchRequestContext = {}
): Promise<OpenWebSearchItem[]> {
  const allResults: OpenWebSearchItem[] = []
  const seenUrls = new Set<string>()
  const maxPage = Math.max(1, Math.min(3, Math.ceil(limit / DEFAULT_PAGE_SIZE)))

  for (let page = 1; page <= maxPage && allResults.length < limit; page += 1) {
    context.signal?.throwIfAborted()
    const pageResults = await searchStartpagePage(query, page, context)
    for (const result of pageResults) {
      if (seenUrls.has(result.url)) continue
      seenUrls.add(result.url)
      allResults.push(result)
    }

    if (pageResults.length === 0) {
      break
    }
  }

  return allResults.slice(0, limit)
}
