/**
 * Derived from Aas-ee/open-webSearch `src/engines/bing/parser.ts` (Apache-2.0).
 */
import { Buffer } from 'node:buffer'

import * as cheerio from 'cheerio'

import type { OpenWebSearchItem } from '../types'

const RESULT_SELECTORS = [
  '#b_results > li.b_algo',
  '#b_results > li.b_ans',
  '#b_results > li:not(.b_ad):not(.b_pag):not(.b_msg)',
  '#b_topw > li.b_algo',
  '#b_topw > li.b_ans',
  '.b_algo',
  '.b_ans'
]

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function decodeBingRedirectTarget(url: URL): string {
  const encodedTarget = url.searchParams.get('u')?.trim()
  if (!encodedTarget) {
    return ''
  }

  const base64Payload = encodedTarget.startsWith('a1') ? encodedTarget.slice(2) : encodedTarget
  try {
    const decodedTarget = Buffer.from(base64Payload, 'base64url').toString('utf8').trim()
    if (decodedTarget.startsWith('http://') || decodedTarget.startsWith('https://')) {
      return decodedTarget
    }
  } catch {
    return ''
  }

  return ''
}

export function sanitizeBingUrl(rawUrl?: string): string {
  if (!rawUrl) {
    return ''
  }

  let resolvedUrl = rawUrl.trim()
  if (!resolvedUrl) {
    return ''
  }

  if (resolvedUrl.startsWith('//')) {
    resolvedUrl = `https:${resolvedUrl}`
  } else if (resolvedUrl.startsWith('/')) {
    if (
      resolvedUrl.startsWith('/search') ||
      resolvedUrl.startsWith('/ck/a') ||
      resolvedUrl.startsWith('/newtabredir')
    ) {
      return ''
    }
    resolvedUrl = `https://www.bing.com${resolvedUrl}`
  }

  if (!resolvedUrl.startsWith('http://') && !resolvedUrl.startsWith('https://')) {
    return ''
  }

  try {
    const url = new URL(resolvedUrl)
    const hostname = url.hostname.toLowerCase()
    const pathname = url.pathname.toLowerCase()

    if (hostname.endsWith('bing.com') && pathname.startsWith('/ck/a')) {
      const decodedTarget = decodeBingRedirectTarget(url)
      return decodedTarget ? sanitizeBingUrl(decodedTarget) : ''
    }

    if (
      hostname.endsWith('bing.com') &&
      ['/search', '/ck/a', '/newtabredir', '/images/', '/videos/'].some((prefix) => pathname.startsWith(prefix))
    ) {
      return ''
    }

    for (const param of ['utm_source', 'utm_medium', 'utm_campaign', 'ref', 'source']) {
      url.searchParams.delete(param)
    }

    return url.toString()
  } catch {
    return ''
  }
}

function extractTitle(element: ReturnType<cheerio.CheerioAPI>, fallbackUrl: string, index: number): string {
  const candidateTitle = normalizeWhitespace(
    element.find('h2 a').first().text() ||
      element.find('.b_tpcn .tptt').first().text() ||
      element.find('.b_title a').first().text() ||
      element.find('a').first().text() ||
      element.find('h2, h3, .b_title, .tptt').first().text()
  )

  if (candidateTitle) {
    return candidateTitle.slice(0, 200)
  }

  if (fallbackUrl) {
    try {
      return `Result from ${new URL(fallbackUrl).hostname}`
    } catch {
      // ignore invalid url
    }
  }

  return normalizeWhitespace(element.text()).slice(0, 50) || `Result ${index + 1}`
}

function extractDescription(element: ReturnType<cheerio.CheerioAPI>, title: string): string {
  const directSnippet = normalizeWhitespace(
    element.find('.b_caption p').first().text() ||
      element.find('.b_caption').first().text() ||
      element.find('.b_snippet, .b_lineclamp2, .b_lineclamp3').first().text()
  )

  if (directSnippet) {
    return directSnippet.slice(0, 400)
  }

  const fallbackText = normalizeWhitespace(element.text()).replace(title, '').trim()
  return fallbackText.slice(0, 400)
}

function extractSource(element: ReturnType<cheerio.CheerioAPI>, url: string): string {
  const sourceText = normalizeWhitespace(
    element.find('.b_tpcn').first().text() ||
      element.find('.b_attribution cite').first().text() ||
      element.find('cite').first().text()
  )

  if (sourceText) {
    return sourceText.slice(0, 200)
  }

  if (!url) {
    return ''
  }

  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function collectFallbackLinks(
  $: cheerio.CheerioAPI,
  limit: number,
  seenUrls: Set<string>,
  results: OpenWebSearchItem[]
): void {
  const linkContainers = $('#b_results a[href], #b_topw a[href], .b_algo a[href], .b_ans a[href]')

  linkContainers.each((index, element) => {
    if (results.length >= limit) {
      return false
    }

    const linkElement = $(element)
    const url = sanitizeBingUrl(
      linkElement.attr('href') || linkElement.attr('redirecturl') || linkElement.attr('data-h')
    )
    if (!url || seenUrls.has(url)) {
      return
    }

    const container = linkElement.closest('li, .b_algo, .b_ans')
    const title = extractTitle(container, url, index)
    let fallbackHost = ''
    try {
      fallbackHost = new URL(url).hostname
    } catch {
      fallbackHost = ''
    }
    const description = extractDescription(container, title) || (fallbackHost ? `Result from ${fallbackHost}` : '')

    seenUrls.add(url)
    results.push({
      title,
      url,
      description,
      source: extractSource(container, url),
      engine: 'bing'
    })
    return
  })
}

export function parseBingSearchResults(htmlContent: string, limit: number): OpenWebSearchItem[] {
  const $ = cheerio.load(htmlContent)
  const results: OpenWebSearchItem[] = []
  const seenUrls = new Set<string>()

  for (const selector of RESULT_SELECTORS) {
    $(selector).each((index, node) => {
      if (results.length >= limit) {
        return false
      }

      const element = $(node)
      if (
        element.hasClass('b_ad') ||
        element.closest('.b_ad').length > 0 ||
        element.hasClass('b_pag') ||
        element.hasClass('b_msg')
      ) {
        return
      }

      const titleLink = element.find('h2 a, .b_title a, a.tilk, a[target="_blank"]').first()
      const url = sanitizeBingUrl(titleLink.attr('href') || titleLink.attr('redirecturl') || titleLink.attr('data-h'))
      if (!url || seenUrls.has(url)) {
        return
      }

      const title = extractTitle(element, url, index)
      const description = extractDescription(element, title)
      if (!title && !description) {
        return
      }

      seenUrls.add(url)
      results.push({
        title,
        url,
        description,
        source: extractSource(element, url),
        engine: 'bing'
      })
      return
    })

    if (results.length >= limit) {
      break
    }
  }

  if (results.length === 0) {
    collectFallbackLinks($, limit, seenUrls, results)
  }

  return results.slice(0, limit)
}
