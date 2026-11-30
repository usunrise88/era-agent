import { describe, expect, it, vi } from 'vitest'

import { WEB_SEARCH_PROVIDER_CATALOG } from '@cherrystudio/web-search/catalog'
import { UtilityProcessError } from '@main/core/utilityProcess/UtilityProcessError'
import { DefaultPreferences } from '@shared/data/preference/preferenceSchemas'
import type { WebSearchProvider } from '@shared/data/preference/preferenceTypes'
import { WEB_SEARCH_PROVIDER_PRESET_MAP } from '@shared/data/presets/webSearchProviders'
import type { WebSearchExecutionConfig } from '@shared/data/types/webSearch'

import { ApiKeyRotationState } from '../../utils/provider'
import { WebPageNotFoundError } from '../../WebPageNotFoundError'
import { OpenWebSearchProvider, type OpenWebSearchExecutor, parseProxyRuleToUrl } from '../api/OpenWebSearchProvider'
import { WEB_SEARCH_PROVIDER_REGISTRY } from '../registry'

const runtimeConfig: WebSearchExecutionConfig = {
  maxResults: 5,
  excludeDomains: [],
  compression: { method: 'none', cutoffLimit: 2000 }
}

const baseProvider: WebSearchProvider = {
  id: 'open-websearch',
  name: 'Open WebSearch',
  type: 'api',
  apiKeys: [],
  capabilities: [
    { feature: 'searchKeywords', requiresApiHost: false, requiresApiKey: false },
    { feature: 'fetchUrls', requiresApiHost: false, requiresApiKey: false }
  ],
  engines: [],
  basicAuthUsername: '',
  basicAuthPassword: ''
}

describe('OpenWebSearchProvider', () => {
  it('is registered in catalog, presets, registry, and set as Era Agent default provider', () => {
    expect(WEB_SEARCH_PROVIDER_CATALOG['open-websearch']).toMatchObject({
      id: 'open-websearch',
      name: 'Open WebSearch',
      capabilities: [
        { capability: 'searchKeywords', apiKey: 'unused', requiresApiHost: false },
        { capability: 'fetchUrls', apiKey: 'unused', requiresApiHost: false }
      ]
    })
    expect(WEB_SEARCH_PROVIDER_PRESET_MAP['open-websearch']).toBeDefined()
    expect(WEB_SEARCH_PROVIDER_REGISTRY['open-websearch']).toBe(OpenWebSearchProvider)
    expect(DefaultPreferences.default['chat.web_search.default_search_keywords_provider']).toBe('open-websearch')
    expect(DefaultPreferences.default['chat.web_search.default_fetch_urls_provider']).toBe('open-websearch')
  })

  it('turns the child process report of a 404 into a missing-page error', async () => {
    const message = 'Page not found: the site returned HTTP 404'
    // The process manager prefixes its own wording, which the model should not be shown.
    const childError = new UtilityProcessError('PROCESS_REMOTE_ERROR', `utility process 'x': ${message}`, {
      processId: 'websearch.openwebsearch',
      remote: { name: 'Error', message, code: 'OPEN_WEBSEARCH_PAGE_NOT_FOUND' }
    })
    const provider = new OpenWebSearchProvider(baseProvider, new ApiKeyRotationState(), {
      executor: { search: vi.fn(), fetchUrl: vi.fn().mockRejectedValue(childError) },
      resolveProxy: async () => undefined
    })

    const error = await provider.fetchUrls('https://example.com/gone', runtimeConfig).catch((reason: Error) => reason)

    expect(error).toBeInstanceOf(WebPageNotFoundError)
    expect((error as Error).message).toBe(message)
  })

  it('searches with the default engines and maps results', async () => {
    const searchMock = vi.fn(async () => ({
      query: 'era agent',
      enginesTried: ['bing', 'duckduckgo'],
      totalResults: 1,
      results: [
        {
          title: 'Era Agent Docs',
          url: 'https://wiki.era-platform.ru/',
          description: 'Documentation for Era Agent',
          source: 'wiki.era-platform.ru',
          engine: 'duckduckgo'
        }
      ],
      partialFailures: [{ engine: 'bing', code: 'empty_results' as const, message: 'empty' }]
    }))

    const executor: OpenWebSearchExecutor = {
      search: searchMock,
      fetchUrl: vi.fn()
    }

    const provider = new OpenWebSearchProvider(baseProvider, new ApiKeyRotationState(), { executor })

    const response = await provider.searchKeywords('era agent', runtimeConfig)

    expect(searchMock).toHaveBeenCalledWith(
      {
        query: 'era agent',
        engines: ['bing', 'duckduckgo', 'brave'],
        limit: 5
      },
      undefined
    )
    expect(response).toEqual({
      query: 'era agent',
      providerId: 'open-websearch',
      capability: 'searchKeywords',
      inputs: ['era agent'],
      results: [
        {
          title: 'Era Agent Docs',
          url: 'https://wiki.era-platform.ru/',
          content: 'Documentation for Era Agent',
          sourceInput: 'era agent'
        }
      ]
    })
  })

  it('proxies fetchUrls and maps readability output', async () => {
    const fetchUrlMock = vi.fn(async () => ({
      url: 'https://example.com/post',
      finalUrl: 'https://example.com/post-final',
      contentType: 'text/html',
      title: 'Post Title',
      retrievalMethod: 'request' as const,
      truncated: true,
      content: 'Extracted article body'
    }))

    const provider = new OpenWebSearchProvider(baseProvider, new ApiKeyRotationState(), {
      executor: { search: vi.fn(), fetchUrl: fetchUrlMock },
      resolveProxy: async () => undefined
    })

    const response = await provider.fetchUrls('https://example.com/post', runtimeConfig)
    expect(fetchUrlMock).toHaveBeenCalledWith(
      { url: 'https://example.com/post', readability: true, proxyUrl: undefined },
      undefined
    )
    expect(response.results).toEqual([
      {
        title: 'Post Title',
        url: 'https://example.com/post-final',
        content: 'Extracted article body',
        sourceInput: 'https://example.com/post',
        truncated: true
      }
    ])
  })

  it('parses Chromium proxy rules cleanly', () => {
    expect(parseProxyRuleToUrl('DIRECT')).toBeUndefined()
    expect(parseProxyRuleToUrl('PROXY corp-proxy.local:8080; DIRECT')).toBe('http://corp-proxy.local:8080')
    expect(parseProxyRuleToUrl('HTTPS secure-proxy.local:8443')).toBe('https://secure-proxy.local:8443')
    expect(parseProxyRuleToUrl('http://user:pass@10.1.2.3:3128')).toBe('http://user:pass@10.1.2.3:3128')
  })

  it('respects already-aborted AbortSignal before executing', async () => {
    const controller = new AbortController()
    controller.abort(new Error('cancelled'))
    const searchMock = vi.fn()
    const provider = new OpenWebSearchProvider(baseProvider, new ApiKeyRotationState(), {
      executor: { search: searchMock, fetchUrl: vi.fn() },
      resolveProxy: async () => undefined
    })

    await expect(provider.searchKeywords('test', runtimeConfig, { signal: controller.signal })).rejects.toThrow(
      'cancelled'
    )
    expect(searchMock).not.toHaveBeenCalled()
  })
})
