import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { AxiosError, type AxiosResponse } from 'axios'
import { net } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { searchBing } from '../engines/bing'
import { parseBingSearchResults } from '../engines/bingParser'
import { parseBraveSearchHtml, searchBrave } from '../engines/brave'
import { parseDuckDuckGoHtml } from '../engines/duckduckgo'
import { fetchWebContent } from '../engines/fetchWebContent'
import { createOpenWebFetchService } from '../fetchServices'
import { __setAxiosRequestForTests, requestWithSafeRedirects } from '../httpRequest'
import { createOpenWebSearchService, normalizeEngineName, normalizeSearchItem } from '../searchService'
import {
  __setDnsLookupForTests,
  assertPublicHttpUrlResolved,
  isPrivateOrLocalHostname,
  isPublicHttpUrl
} from '../urlSafety'

function collectTsFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name === '__tests__') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full))
    } else if (entry.name.endsWith('.ts')) {
      files.push(full)
    }
  }
  return files
}

describe('open-webSearch pure-HTTP core', () => {
  afterEach(() => {
    __setDnsLookupForTests()
    __setAxiosRequestForTests()
    vi.restoreAllMocks()
  })

  describe('SSRF protection (urlSafety & safe redirects)', () => {
    it.each([
      'http://localhost/admin',
      'http://sub.localhost/secret',
      'http://127.0.0.1:8080/internal',
      'http://10.0.0.1/metrics',
      'http://172.16.0.5/api',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'file:///etc/passwd',
      'ftp://example.com/file'
    ])('rejects private, metadata, or non-HTTP(S) URL: %s', async (blockedUrl) => {
      expect(isPublicHttpUrl(blockedUrl)).toBe(false)
      await expect(assertPublicHttpUrlResolved(blockedUrl)).rejects.toThrow()
    })

    it('detects private/local hostnames including IPv4-mapped IPv6', () => {
      expect(isPrivateOrLocalHostname('127.0.0.1')).toBe(true)
      expect(isPrivateOrLocalHostname('::ffff:169.254.169.254')).toBe(true)
      expect(isPrivateOrLocalHostname('example.com')).toBe(false)
    })

    it('blocks DNS rebinding to private IPs', async () => {
      __setDnsLookupForTests(async () => [{ address: '169.254.169.254' }])
      await expect(assertPublicHttpUrlResolved('https://rebind.example.com/secret')).rejects.toThrow(
        /resolves to private IP/i
      )
    })

    it('blocks HTTP redirects that jump from a public host to a private IP', async () => {
      __setDnsLookupForTests(async (hostname) => {
        if (hostname === 'public.example.com') return [{ address: '93.184.216.34' }]
        return [{ address: '127.0.0.1' }]
      })

      __setAxiosRequestForTests(async () => {
        return {
          status: 302,
          statusText: 'Found',
          headers: { location: 'http://127.0.0.1/internal' },
          config: {} as never,
          data: ''
        } satisfies AxiosResponse
      })

      await expect(requestWithSafeRedirects('GET', 'https://public.example.com/start')).rejects.toThrow(
        /private or local network/i
      )
    })
  })

  describe('searchService normalization and multi-engine fallback', () => {
    it('normalizes whitespace, fills source hostname, and drops private URLs', () => {
      expect(
        normalizeSearchItem({
          title: '  Era   Agent  ',
          url: 'https://era-platform.ru/docs',
          description: '  Multi-engine\n  search  ',
          source: '',
          engine: 'bing'
        })
      ).toEqual({
        title: 'Era Agent',
        url: 'https://era-platform.ru/docs',
        description: 'Multi-engine search',
        source: 'era-platform.ru',
        engine: 'bing'
      })

      expect(
        normalizeSearchItem({
          title: 'Local',
          url: 'http://127.0.0.1:9000/secret',
          description: 'blocked',
          source: '127.0.0.1',
          engine: 'bing'
        })
      ).toBeNull()
    })

    it('normalizes engine aliases cleanly', () => {
      expect(normalizeEngineName('DDG')).toBe('duckduckgo')
      expect(normalizeEngineName('  Brave  ')).toBe('brave')
      expect(normalizeEngineName('HN')).toBe('hackernews')
    })

    it('falls back to subsequent engines when primary throws or returns empty results', async () => {
      const bing = vi.fn(async () => {
        throw new Error('Bing anti-bot challenge')
      })
      const duckduckgo = vi.fn(async () => [])
      const brave = vi.fn(async () => [
        {
          title: 'Era Platform',
          url: 'https://era-platform.ru/',
          description: 'Enterprise AI platform',
          source: 'era-platform.ru',
          engine: 'brave'
        },
        {
          title: 'Duplicate Era Platform',
          url: 'https://era-platform.ru/',
          description: 'Duplicate entry',
          source: 'era-platform.ru',
          engine: 'brave'
        }
      ])

      const service = createOpenWebSearchService({ bing, duckduckgo, brave })
      const output = await service.execute({
        query: 'era platform',
        engines: ['bing', 'duckduckgo', 'brave'],
        limit: 5
      })

      expect(output.enginesTried).toEqual(['bing', 'duckduckgo', 'brave'])
      expect(output.results).toHaveLength(1)
      expect(output.results[0]).toMatchObject({
        title: 'Era Platform',
        url: 'https://era-platform.ru/',
        engine: 'brave'
      })
      expect(output.partialFailures).toEqual([
        expect.objectContaining({ engine: 'bing', code: 'engine_error' }),
        expect.objectContaining({ engine: 'duckduckgo', code: 'empty_results' })
      ])
    })

    it('throws an aggregated error when every configured engine fails', async () => {
      const service = createOpenWebSearchService({
        bing: async () => {
          throw new Error('bing down')
        },
        duckduckgo: async () => {
          throw new Error('ddg down')
        }
      })

      await expect(service.execute({ query: 'test', engines: ['bing', 'duckduckgo'], limit: 3 })).rejects.toThrow(
        /bing: bing down; duckduckgo: ddg down/
      )
    })
  })

  describe('engine requests', () => {
    const htmlResponse = (html: string) => new Response(html, { headers: { 'content-type': 'text/html' } })

    afterEach(() => {
      vi.mocked(net.fetch).mockReset()
    })

    it('reaches Bing through the Chromium network stack with a Referer', async () => {
      // Bing answers other clients with 200 and unrelated or empty pages, so only this request shape works.
      vi.mocked(net.fetch).mockImplementation(async (input) => {
        const trusted = (input as Request).headers.get('referer') === 'https://www.bing.com/'
        return htmlResponse(
          trusted
            ? '<ol id="b_results"><li class="b_algo"><h2><a href="https://example.org/news">News</a></h2></li></ol>'
            : '<ol id="b_results"></ol>'
        )
      })

      const results = await searchBing('latest news', 5)

      expect(results.map((result) => result.url)).toEqual(['https://example.org/news'])
    })

    it('obtains Bing cookies before the first search of a process', async () => {
      vi.resetModules()
      const { net: coldNet } = await import('electron')
      const { searchBing: coldSearchBing } = await import('../engines/bing')
      let hasCookies = false
      vi.mocked(coldNet.fetch).mockImplementation(async (input) => {
        if (new URL((input as Request).url).pathname === '/') {
          hasCookies = true
          return htmlResponse('')
        }
        return htmlResponse(
          hasCookies
            ? '<ol id="b_results"><li class="b_algo"><h2><a href="https://example.org/news">News</a></h2></li></ol>'
            : '<ol id="b_results"></ol>'
        )
      })

      const results = await coldSearchBing('latest news', 5)

      expect(results.map((result) => result.url)).toEqual(['https://example.org/news'])
    })

    it('keeps the query out of the Bing anti-bot error, which reaches the log', async () => {
      vi.mocked(net.fetch).mockImplementation(async () =>
        htmlResponse('<title>private query - captcha</title><div id="b_captcha"></div>')
      )

      const error = await searchBing('private query', 5).catch((reason: Error) => reason)

      expect((error as Error).message).toMatch(/anti-bot/)
      expect((error as Error).message).not.toContain('private query')
    })

    it('says why Brave yields nothing when it encrypts its result links', async () => {
      vi.mocked(net.fetch).mockImplementation(async () =>
        htmlResponse('<div class="snippet" data-type="web"><a href="/go/v1/AVq05kAeZ3dRaw1m">Result</a></div>')
      )

      await expect(searchBrave('anything', 5)).rejects.toThrow(/encrypted result links/)
    })
  })

  describe('page fetch outcomes', () => {
    const respondWith = (data: string) =>
      __setAxiosRequestForTests(async () => ({
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'text/html; charset=utf-8' },
        config: {} as never,
        data
      }))

    it.each([404, 410])('reports HTTP %i from the site as a missing page', async (status) => {
      __setDnsLookupForTests(async () => [{ address: '93.184.216.34' }])
      __setAxiosRequestForTests(async () => {
        throw new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, { status } as AxiosResponse)
      })

      await expect(fetchWebContent('https://example.com/gone')).rejects.toMatchObject({
        code: 'OPEN_WEBSEARCH_PAGE_NOT_FOUND',
        message: `Page not found: the site returned HTTP ${status}`
      })
    })

    it('does not print a page with unparsable CSS to stderr, which the app copies into its log', async () => {
      __setDnsLookupForTests(async () => [{ address: '93.184.216.34' }])
      respondWith(
        `<html><head><style>.a { & .b { @media (max-width: 7px) { color: red; } } }</style></head><body><article><p>${'Readable text. '.repeat(20)}</p></article></body></html>`
      )
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

      await fetchWebContent('https://example.com/styled')

      expect(consoleError).not.toHaveBeenCalled()
    })
  })

  describe('HTML parsers and fetch service', () => {
    it('decodes Bing /ck/a base64url redirect links and ignores ad blocks', () => {
      const encoded = `a1${Buffer.from('https://example.org/article?utm_source=bing&id=7', 'utf8').toString('base64url')}`
      const html = `
        <ol id="b_results">
          <li class="b_ad"><h2><a href="https://ads.example.org">Sponsored Ad</a></h2></li>
          <li class="b_algo">
            <h2><a href="https://www.bing.com/ck/a?u=${encoded}">Clean Result</a></h2>
            <div class="b_caption"><p>Helpful summary text.</p></div>
            <cite>example.org</cite>
          </li>
        </ol>
      `

      const parsed = parseBingSearchResults(html, 5)
      expect(parsed).toEqual([
        {
          title: 'Clean Result',
          url: 'https://example.org/article?id=7',
          description: 'Helpful summary text.',
          source: 'example.org',
          engine: 'bing'
        }
      ])
    })

    it("skips Bing's own image and video viewers that answer blocks put among the results", () => {
      const html = `
        <ol id="b_results">
          <li class="b_ans"><a target="_blank" href="/images/search?view=detailV2&ccid=abc">Soup - Recipes</a></li>
          <li class="b_ans"><a target="_blank" href="https://www.bing.com/videos/riverview/relatedvideo?q=soup">Soup video</a></li>
          <li class="b_algo"><h2><a href="https://example.org/soup">Soup</a></h2></li>
        </ol>
      `
      expect(parseBingSearchResults(html, 5).map((result) => result.url)).toEqual(['https://example.org/soup'])
    })

    it('decodes DuckDuckGo redirect links and filters ads', () => {
      const html = `
        <div class="result result--ad"><a class="result__a" href="https://ad.example">Ad</a></div>
        <div class="result">
          <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.example.com%2Fguide">Guide Title</a>
          <a class="result__snippet">Guide description here.</a>
          <a class="result__url">docs.example.com</a>
        </div>
      `
      expect(parseDuckDuckGoHtml(html, 5)).toEqual([
        {
          title: 'Guide Title',
          url: 'https://docs.example.com/guide',
          description: 'Guide description here.',
          source: 'docs.example.com',
          engine: 'duckduckgo'
        }
      ])
    })

    it('parses Brave search snippets', () => {
      const html = `
        <div id="results">
          <div class="snippet">
            <div class="result-content">
              <a href="https://brave.example.com/post">
                <span class="site-name-wrapper">brave.example.com</span>
                <span class="search-snippet-title">Brave Post</span>
              </a>
              <div class="generic-snippet">Brave snippet body</div>
            </div>
          </div>
        </div>
      `
      expect(parseBraveSearchHtml(html, 5)).toEqual([
        {
          title: 'Brave Post',
          url: 'https://brave.example.com/post',
          description: 'Brave snippet body',
          source: 'brave.example.com',
          engine: 'brave'
        }
      ])
    })

    it('extracts readable article content via fetchWebContent while enforcing SSRF rules', async () => {
      __setDnsLookupForTests(async () => [{ address: '93.184.216.34' }])
      __setAxiosRequestForTests(async () => ({
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'text/html; charset=utf-8' },
        config: {} as never,
        data: `<!doctype html><html><head><title>Test Article</title></head><body><article><h1>Test Article</h1><p>${'Readable paragraph content for Era Agent. '.repeat(8)}</p></article></body></html>`
      }))

      const result = await fetchWebContent('https://example.com/article', 5000, { readability: true })
      expect(result.title).toBe('Test Article')
      expect(result.content).toContain('Readable paragraph content for Era Agent.')
      expect(result.retrievalMethod).toBe('request')

      const fetchService = createOpenWebFetchService()
      await expect(fetchService.execute({ url: 'http://127.0.0.1:8080/private' })).rejects.toThrow(
        /Invalid or disallowed URL/
      )
    })
  })

  describe('pure-JS guarantee (no koffi or playwright)', () => {
    it('contains zero koffi or playwright imports in openWebSearch and utilityEntries', () => {
      const openWebSearchDir = join(__dirname, '..')
      const utilityEntriesDir = join(__dirname, '..', '..', 'utilityEntries')
      const files = [...collectTsFiles(openWebSearchDir), ...collectTsFiles(utilityEntriesDir)]
      expect(files.length).toBeGreaterThan(5)

      for (const file of files) {
        const content = readFileSync(file, 'utf8')
        expect(content, `${file} must not import koffi`).not.toMatch(/from\s+['"]koffi['"]|require\(['"]koffi['"]\)/)
        expect(content, `${file} must not import playwright`).not.toMatch(
          /from\s+['"]playwright(?:-core)?['"]|require\(['"]playwright(?:-core)?['"]\)/
        )
      }
    })
  })
})
