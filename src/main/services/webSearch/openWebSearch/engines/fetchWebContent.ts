/**
 * Derived from Aas-ee/open-webSearch `src/engines/web/fetchWebContent.ts` (Apache-2.0).
 * Pure-HTTP implementation only (Playwright, browserCookies, and koffi paths removed).
 */
import { Readability } from '@mozilla/readability'
import axios from 'axios'
import * as cheerio from 'cheerio'
import { JSDOM, VirtualConsole } from 'jsdom'

import { buildAxiosRequestOptions, requestWithSafeRedirects } from '../httpRequest'
import { OPEN_WEBSEARCH_PAGE_NOT_FOUND_CODE, type OpenWebFetchResult, type OpenWebSearchRequestContext } from '../types'
import { assertPublicHttpUrl, assertPublicHttpUrlResolved } from '../urlSafety'

const DEFAULT_TIMEOUT_MS = 20_000
const DEFAULT_MAX_CHARS = 30_000
const MIN_MAX_CHARS = 1_000
const MAX_MAX_CHARS = 200_000
const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024

type HtmlExtractionResult = {
  title: string
  text: string
  mode: 'container' | 'body' | 'metadata'
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function clampMaxChars(value: number): number {
  return Math.max(MIN_MAX_CHARS, Math.min(MAX_MAX_CHARS, value))
}

function looksLikeHtml(raw: string): boolean {
  return /<!doctype html|<html[\s>]|<body[\s>]/i.test(raw)
}

function isMarkdownPath(url: URL): boolean {
  const pathname = url.pathname.toLowerCase()
  return pathname.endsWith('.md') || pathname.endsWith('.markdown') || pathname.endsWith('.mdx')
}

function isMarkdownContentType(contentType: string): boolean {
  const ct = contentType.toLowerCase()
  return ct.includes('text/markdown') || ct.includes('application/markdown') || ct.includes('text/x-markdown')
}

function extractMainTextFromHtml(html: string): HtmlExtractionResult {
  const $ = cheerio.load(html)
  const title = $('title').first().text().trim()
  const metaDescription =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    ''

  $('script, style, noscript, template, iframe, svg, canvas').remove()

  const preferredContainers = [
    'article',
    'main',
    '[role="main"]',
    '.markdown-body',
    '.article-content',
    '.post-content',
    '.entry-content',
    '.content'
  ]

  let selectedText = ''
  let mode: HtmlExtractionResult['mode'] = 'metadata'
  for (const selector of preferredContainers) {
    const container = $(selector).first()
    if (container.length === 0) continue

    const candidate = normalizeText(container.text())
    if (candidate.length >= 120) {
      selectedText = candidate
      mode = 'container'
      break
    }
  }

  if (!selectedText) {
    const body = $('body')
    selectedText = normalizeText(body.length > 0 ? body.text() : $.root().text())
    if (selectedText) {
      mode = 'body'
    }
  }

  if (!selectedText) {
    selectedText = normalizeText([title, metaDescription].filter(Boolean).join('\n\n'))
    mode = 'metadata'
  }

  return { title, text: selectedText, mode }
}

// A silent console: jsdom otherwise prints a page's unparsable CSS to stderr, which lands in the app log.
function extractReadableTextFromHtml(html: string): string {
  const dom = new JSDOM(html, { virtualConsole: new VirtualConsole() })
  try {
    return normalizeText(dom.window.document.body.textContent || '')
  } finally {
    dom.window.close()
  }
}

function parseReadabilityArticle(html: string, finalUrl: string) {
  const dom = new JSDOM(html, { url: finalUrl, virtualConsole: new VirtualConsole() })
  try {
    return new Readability(dom.window.document).parse()
  } finally {
    dom.window.close()
  }
}

export async function fetchWebContent(
  url: string,
  maxChars: number = DEFAULT_MAX_CHARS,
  options: { readability?: boolean } & OpenWebSearchRequestContext = {}
): Promise<OpenWebFetchResult> {
  const parsedUrl = new URL(url)
  const fakeIpCidrs = options.fakeIpCidrs ?? []
  await assertPublicHttpUrlResolved(parsedUrl, 'Request URL', fakeIpCidrs)

  const requestOptions = buildAxiosRequestOptions({
    decompress: true,
    proxyUrl: options.proxyUrl,
    signal: options.signal,
    fakeIpCidrs,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
      Accept: 'text/markdown,text/plain,text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'
    },
    maxBodyLength: MAX_DOWNLOAD_BYTES,
    maxContentLength: MAX_DOWNLOAD_BYTES,
    maxRedirects: 5,
    responseType: 'text',
    timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  })

  const response = await requestWithSafeRedirects(
    'GET',
    parsedUrl.toString(),
    requestOptions,
    'Request URL',
    fakeIpCidrs
  ).catch((error: unknown) => {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined
    if (status === 404 || status === 410) {
      throw Object.assign(new Error(`Page not found: the site returned HTTP ${status}`), {
        code: OPEN_WEBSEARCH_PAGE_NOT_FOUND_CODE
      })
    }
    throw error
  })

  const contentType = String(response.headers['content-type'] || '').toLowerCase()
  const finalUrl = response.request?.res?.responseUrl || parsedUrl.toString()
  assertPublicHttpUrl(finalUrl, 'Final URL')

  const raw = typeof response.data === 'string' ? response.data : JSON.stringify(response.data, null, 2)
  const contentLength = Number(response.headers['content-length'])
  if (Number.isFinite(contentLength) && contentLength > MAX_DOWNLOAD_BYTES) {
    throw new Error(`Response body too large (${contentLength} bytes). Max allowed is ${MAX_DOWNLOAD_BYTES} bytes`)
  }

  let title = ''
  let extractedContent = ''
  let readabilityApplied = false
  const finalParsedUrl = new URL(finalUrl)

  if (isMarkdownPath(finalParsedUrl) || isMarkdownContentType(contentType)) {
    extractedContent = normalizeText(raw)
  } else if (contentType.includes('text/html') || looksLikeHtml(raw)) {
    const htmlExtraction = extractMainTextFromHtml(raw)
    title = htmlExtraction.title
    extractedContent = htmlExtraction.text

    if (options.readability !== false) {
      try {
        const article = parseReadabilityArticle(raw, finalUrl)
        if (article?.content) {
          const readableText = normalizeText(article.textContent || extractReadableTextFromHtml(article.content))
          if (readableText) {
            readabilityApplied = true
            title = article.title?.trim() || title
            extractedContent = readableText
          }
        }
      } catch {
        // Keep cheerio extraction when Readability cannot parse the document.
      }
    }
  } else {
    extractedContent = normalizeText(raw)
  }

  if (!extractedContent) {
    throw new Error('No readable content was extracted from this URL')
  }

  const targetMaxChars = clampMaxChars(maxChars)
  const truncated = extractedContent.length > targetMaxChars
  const content = truncated
    ? `${extractedContent.slice(0, targetMaxChars)}\n\n[...truncated ${extractedContent.length - targetMaxChars} characters]`
    : extractedContent

  return {
    url: parsedUrl.toString(),
    finalUrl,
    contentType: contentType || 'unknown',
    title: title || finalParsedUrl.hostname,
    retrievalMethod: 'request',
    truncated,
    content,
    readabilityApplied
  }
}
