import { session } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { isUtilityProcessError } from '@main/core/utilityProcess/UtilityProcessError'
import type { WebSearchProvider } from '@shared/data/preference/preferenceTypes'
import type { WebSearchExecutionConfig, WebSearchResponse } from '@shared/data/types/webSearch'

import {
  DEFAULT_OPEN_WEBSEARCH_ENGINES,
  OPEN_WEBSEARCH_BLOCKED_CODE,
  OPEN_WEBSEARCH_PAGE_NOT_FOUND_CODE
} from '../../openWebSearch/types'
import type {
  OpenWebFetchRequestInput,
  OpenWebFetchResult,
  OpenWebSearchExecutionInput,
  OpenWebSearchExecutionResult
} from '../../openWebSearch/types'
import { openWebSearchProcess } from '../../openWebSearchProcess'
import type { ApiKeyRotationState } from '../../utils/provider'
import { WebPageNotFoundError } from '../../WebPageNotFoundError'
import { WebSearchSlowedError } from '../../WebSearchSlowedError'
import { BaseWebSearchProvider } from '../base/BaseWebSearchProvider'

const logger = loggerService.withContext('OpenWebSearchProvider')

/** A pause this long is worth telling the user about. */
const NOTICE_DELAY_MS = 2000

export interface OpenWebSearchExecutor {
  search(input: OpenWebSearchExecutionInput, signal?: AbortSignal): Promise<OpenWebSearchExecutionResult>
  fetchUrl(input: OpenWebFetchRequestInput, signal?: AbortSignal): Promise<OpenWebFetchResult>
}

export function parseProxyRuleToUrl(rule: string): string | undefined {
  const trimmed = rule.trim()
  if (!trimmed || trimmed.toUpperCase() === 'DIRECT') {
    return undefined
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed
  }

  const firstHop = trimmed
    .split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry && entry.toUpperCase() !== 'DIRECT')

  if (!firstHop) {
    return undefined
  }

  const match = /^(PROXY|HTTP|HTTPS)\s+(.+)$/i.exec(firstHop)
  if (!match) {
    return undefined
  }

  const scheme = match[1].toUpperCase() === 'HTTPS' ? 'https' : 'http'
  const hostPort = match[2].trim()
  return hostPort ? `${scheme}://${hostPort}` : undefined
}

export async function resolveConfiguredProxyUrl(targetUrl: string): Promise<string | undefined> {
  try {
    // PreferenceService is not conditional: getOptional() throws for it, which is why every
    // Open WebSearch request failed while resolving its proxy.
    const preferenceService = application.get('PreferenceService')

    const mode = preferenceService.get('app.proxy.mode')
    if (mode === 'none') {
      return undefined
    }

    if (mode === 'custom') {
      const configuredUrl = preferenceService.get('app.proxy.url')?.trim()
      if (!configuredUrl) {
        return undefined
      }
      if (/^https?:\/\//i.test(configuredUrl)) {
        return configuredUrl
      }
      if (!configuredUrl.includes('://')) {
        return `http://${configuredUrl}`
      }
      // HttpsProxyAgent handles HTTP/HTTPS proxies; skip unsupported custom schemes (e.g. socks5).
      return undefined
    }

    if (mode === 'system' && session?.defaultSession?.resolveProxy) {
      const resolved = await session.defaultSession.resolveProxy(targetUrl)
      return parseProxyRuleToUrl(resolved)
    }
  } catch (error) {
    logger.warn('Failed to resolve proxy configuration for Open WebSearch; falling back to direct connection', {
      error: error instanceof Error ? error.message : String(error)
    })
  }

  return undefined
}

function createUtilityProcessExecutor(): OpenWebSearchExecutor {
  return {
    async search(input, signal) {
      const client = application.get('UtilityProcessManager').client(openWebSearchProcess)
      return client.request('search', input, { signal })
    },
    async fetchUrl(input, signal) {
      const client = application.get('UtilityProcessManager').client(openWebSearchProcess)
      return client.request('fetchUrl', input, { signal })
    }
  }
}

export class OpenWebSearchProvider extends BaseWebSearchProvider {
  private readonly executor: OpenWebSearchExecutor
  private readonly resolveProxy: (targetUrl: string) => Promise<string | undefined>

  constructor(
    provider: WebSearchProvider,
    apiKeyRotationState: ApiKeyRotationState,
    options?: {
      executor?: OpenWebSearchExecutor
      resolveProxy?: (targetUrl: string) => Promise<string | undefined>
    }
  ) {
    super(provider, apiKeyRotationState)
    this.executor = options?.executor ?? createUtilityProcessExecutor()
    this.resolveProxy = options?.resolveProxy ?? resolveConfiguredProxyUrl
  }

  async searchKeywords(
    query: string,
    config: WebSearchExecutionConfig,
    httpOptions?: RequestInit
  ): Promise<WebSearchResponse> {
    const signal = httpOptions?.signal ?? undefined
    signal?.throwIfAborted()

    const engines = this.provider.engines.length > 0 ? this.provider.engines : [...DEFAULT_OPEN_WEBSEARCH_ENGINES]
    const preferences = application.get('PreferenceService')
    const pacing = {
      freePerMinute: preferences.get('chat.web_search.throttle.free_per_minute'),
      maxDelayMs: preferences.get('chat.web_search.throttle.max_delay_seconds') * 1000
    }
    const result = await this.executor
      .search({ query, engines, limit: config.maxResults, pacing }, signal)
      .catch((error: unknown) => {
        if (isUtilityProcessError(error) && error.remote?.code === OPEN_WEBSEARCH_BLOCKED_CODE) {
          application.get('IpcApiService').broadcast('web_search.slowed', { blocked: true })
          throw new WebSearchSlowedError(error.remote.message, { cause: error })
        }
        throw error
      })
    if (result.delayedMs >= NOTICE_DELAY_MS) {
      application.get('IpcApiService').broadcast('web_search.slowed', { blocked: false })
    }

    if (result.partialFailures.length > 0) {
      logger.warn('Open WebSearch completed with partial engine failures', {
        enginesTried: result.enginesTried,
        partialFailures: result.partialFailures
      })
    }

    return {
      query,
      providerId: this.provider.id,
      capability: 'searchKeywords',
      inputs: [query],
      results: result.results.map((item) => ({
        title: item.title,
        url: item.url,
        content: item.description || item.title,
        sourceInput: query
      }))
    }
  }

  async fetchUrls(
    query: string,
    _config: WebSearchExecutionConfig,
    httpOptions?: RequestInit
  ): Promise<WebSearchResponse> {
    const signal = httpOptions?.signal ?? undefined
    signal?.throwIfAborted()

    const url = query.trim()
    const proxyUrl = await this.resolveProxy(url)
    const fetched = await this.executor
      .fetchUrl(
        {
          url,
          readability: true,
          proxyUrl
        },
        signal
      )
      .catch((error: unknown) => {
        if (isUtilityProcessError(error) && error.remote?.code === OPEN_WEBSEARCH_PAGE_NOT_FOUND_CODE) {
          throw new WebPageNotFoundError(error.remote.message, { cause: error })
        }
        throw error
      })

    return {
      query: url,
      providerId: this.provider.id,
      capability: 'fetchUrls',
      inputs: [url],
      results: [
        {
          title: fetched.title || fetched.finalUrl,
          url: fetched.finalUrl || url,
          content: fetched.content,
          sourceInput: url,
          ...(fetched.truncated ? { truncated: true } : {})
        }
      ]
    }
  }
}
