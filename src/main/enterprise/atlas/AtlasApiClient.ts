import * as fs from 'node:fs/promises'
import * as path from 'node:path'

import { loggerService } from '@logger'
import type {
  AtlasChunkingStrategy,
  AtlasClientLimits,
  AtlasCrawlScope,
  AtlasIndexingStatus,
  AtlasJob,
  AtlasKnowledgeBase,
  AtlasKnowledgeBasePage,
  AtlasManualSourceDetail,
  AtlasMe,
  AtlasOcrMode,
  AtlasRetrieveMode,
  AtlasRetrieveResponse,
  AtlasSourcePage,
  AtlasSourceStatus,
  AtlasSourceType,
  AtlasUploadItem
} from '@shared/ipc/schemas/atlas'

const logger = loggerService.withContext('AtlasApiClient')

export type AtlasFetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export class AtlasApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string | null = null,
    public readonly detail: string | null = null,
    public readonly retryAfterSeconds: number | null = null
  ) {
    super(message)
    this.name = 'AtlasApiError'
  }
}

export class AtlasNotConfiguredError extends Error {
  constructor(message = 'Atlas is not enabled or configured for the active organization') {
    super(message)
    this.name = 'AtlasNotConfiguredError'
  }
}

/**
 * A knowledge base id Atlas does not serve to the signed-in organization.
 *
 * Atlas answers 404 both for an unknown id and for a base owned by another domain, so the
 * two causes are indistinguishable on the wire; the message says so instead of reporting a
 * bare HTTP 404 the user cannot act on.
 */
export class AtlasKnowledgeBaseUnavailableError extends Error {
  constructor(
    public readonly knowledgeBaseId: string,
    public readonly organizationName: string | null
  ) {
    super(
      organizationName
        ? `Knowledge base '${knowledgeBaseId}' is not available in the organization ${organizationName}. Ask an administrator to grant access, or pick another base.`
        : `Knowledge base '${knowledgeBaseId}' is not available to the signed-in account. Ask an administrator to grant access, or pick another base.`
    )
    this.name = 'AtlasKnowledgeBaseUnavailableError'
  }
}

export interface AtlasApiClientDeps {
  getBaseUrl: () => string | null
  getToken: (options?: { forceRefresh?: boolean }) => Promise<string>
  fetchFn?: AtlasFetchLike
  timeoutMs?: number
}

export interface AtlasListKnowledgeBasesParams {
  active?: boolean
  q?: string
  limit?: number
  offset?: number
}

export interface AtlasCreateKnowledgeBasePayload {
  name: string
  description?: string | null
  ocr_mode?: AtlasOcrMode
  chunking_strategy?: AtlasChunkingStrategy
}

export interface AtlasUpdateKnowledgeBasePayload {
  name?: string
  description?: string | null
  active?: boolean
  ocr_mode?: AtlasOcrMode
  chunking_strategy?: AtlasChunkingStrategy
}

export interface AtlasListSourcesParams {
  q?: string
  status?: AtlasSourceStatus
  type?: AtlasSourceType
  limit?: number
  offset?: number
}

export interface AtlasAddUrlPayload {
  url: string
  type?: 'url' | 'sitemap' | 'crawl'
  max_depth?: number
  max_pages?: number
  crawl_scope?: AtlasCrawlScope
}

export interface AtlasRetrieveParams {
  query: string
  knowledgeBaseIds?: readonly string[]
  mode?: AtlasRetrieveMode
  topK?: number
}

const DEFAULT_TIMEOUT_MS = 30_000
const UPLOAD_TIMEOUT_MS = 120_000

export function normalizeAtlasBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    throw new AtlasNotConfiguredError()
  }
  const parsed = new URL(trimmed)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AtlasNotConfiguredError('Atlas base URL must use http or https')
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '')
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const encoded = search.toString()
  return encoded ? `?${encoded}` : ''
}

function parseRetryAfter(headerValue: string | null): number | null {
  if (!headerValue) return null
  const num = Number(headerValue.trim())
  return Number.isFinite(num) && num > 0 ? num : null
}

async function parseErrorResponse(response: Response): Promise<AtlasApiError> {
  const retryAfter = parseRetryAfter(response.headers.get('retry-after'))
  const text = await response.text().catch(() => '')
  let code: string | null = null
  let detail: string | null = null

  if (text) {
    try {
      const json = JSON.parse(text) as { error?: unknown; detail?: unknown }
      if (typeof json.error === 'string' && json.error) {
        code = json.error
      }
      if (typeof json.detail === 'string' && json.detail) {
        detail = json.detail
      } else if (Array.isArray(json.detail) && json.detail.length > 0) {
        const first = json.detail[0] as { msg?: unknown }
        if (typeof first?.msg === 'string') {
          detail = first.msg
        }
      }
    } catch {
      detail = text.slice(0, 300)
    }
  }

  let message = detail || response.statusText || `Atlas request failed with HTTP ${response.status}`
  if (response.status === 409 && code === 'source_exists') {
    message = detail || 'This URL is already registered in this knowledge base'
  }

  return new AtlasApiError(message, response.status, code, detail, retryAfter)
}

export class AtlasApiClient {
  private readonly fetchFn: AtlasFetchLike
  private readonly timeoutMs: number

  constructor(private readonly deps: AtlasApiClientDeps) {
    this.fetchFn = deps.fetchFn ?? ((input, init) => fetch(input, init))
    this.timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  private resolveApiUrl(apiPath: string): string {
    const rawBase = this.deps.getBaseUrl()
    if (!rawBase) {
      throw new AtlasNotConfiguredError()
    }
    const base = normalizeAtlasBaseUrl(rawBase)
    const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`
    return `${base}/api/v1${normalizedPath}`
  }

  private async requestJson<T>(
    apiPath: string,
    init: {
      method?: string
      body?: FormData | string | Record<string, unknown>
      timeoutMs?: number
    } = {}
  ): Promise<T> {
    const response = await this.executeWithAuthRetry(apiPath, init)
    if (response.status === 204) {
      return undefined as T
    }
    return (await response.json()) as T
  }

  private async requestVoid(apiPath: string, init: { method?: string } = {}): Promise<void> {
    const response = await this.executeWithAuthRetry(apiPath, init)
    void response.body?.cancel?.().catch(() => undefined)
  }

  private async executeWithAuthRetry(
    apiPath: string,
    init: {
      method?: string
      body?: FormData | string | Record<string, unknown>
      timeoutMs?: number
    }
  ): Promise<Response> {
    const sendOnce = async (forceRefresh: boolean): Promise<{ response: Response; durationMs: number }> => {
      const method = init.method ?? 'GET'
      const startedAt = Date.now()
      const url = this.resolveApiUrl(apiPath)
      const token = await this.deps.getToken(forceRefresh ? { forceRefresh: true } : undefined)
      const headers = new Headers()
      headers.set('Authorization', `Bearer ${token}`)
      headers.set('Accept', 'application/json')

      let requestBody: BodyInit | undefined
      if (init.body !== undefined) {
        if (init.body instanceof FormData || typeof init.body === 'string') {
          requestBody = init.body
        } else {
          headers.set('Content-Type', 'application/json')
          requestBody = JSON.stringify(init.body)
        }
      }

      const response = await this.fetchFn(url, {
        method,
        headers,
        ...(requestBody !== undefined ? { body: requestBody } : {}),
        signal: AbortSignal.timeout(init.timeoutMs ?? this.timeoutMs)
      })

      // Atlas used to fail silently: nothing in the logs said which call broke. One line per
      // non-2xx keeps support able to answer "where did it break" without a debug build.
      if (!response.ok) {
        logger.warn('Atlas API request failed', {
          method,
          path: apiPath,
          status: response.status,
          durationMs: Date.now() - startedAt,
          tokenRefreshed: forceRefresh
        })
      }

      return { response, durationMs: Date.now() - startedAt }
    }

    const first = await sendOnce(false)
    let response = first.response
    if (response.status === 401) {
      logger.warn('Atlas API answered 401; retrying once with a refreshed token', {
        method: init.method ?? 'GET',
        path: apiPath
      })
      void response.body?.cancel?.().catch(() => undefined)
      response = (await sendOnce(true)).response
    }

    if (!response.ok) {
      throw await parseErrorResponse(response)
    }

    return response
  }

  public getMe(): Promise<AtlasMe> {
    return this.requestJson<AtlasMe>('/me')
  }

  public listKnowledgeBases(params: AtlasListKnowledgeBasesParams = {}): Promise<AtlasKnowledgeBasePage> {
    const qs = buildQueryString({
      limit: params.limit ?? 100,
      offset: params.offset ?? 0,
      active: params.active,
      q: params.q?.trim()
    })
    return this.requestJson<AtlasKnowledgeBasePage>(`/knowledge-bases${qs}`)
  }

  public createKnowledgeBase(domainId: string, payload: AtlasCreateKnowledgeBasePayload): Promise<AtlasKnowledgeBase> {
    return this.requestJson<AtlasKnowledgeBase>(`/domains/${encodeURIComponent(domainId)}/knowledge-bases`, {
      method: 'POST',
      body: {
        name: payload.name,
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(payload.ocr_mode ? { ocr_mode: payload.ocr_mode } : {}),
        ...(payload.chunking_strategy ? { chunking_strategy: payload.chunking_strategy } : {})
      }
    })
  }

  public getKnowledgeBase(kbId: string): Promise<AtlasKnowledgeBase> {
    return this.requestJson<AtlasKnowledgeBase>(`/knowledge-bases/${encodeURIComponent(kbId)}`)
  }

  public updateKnowledgeBase(kbId: string, payload: AtlasUpdateKnowledgeBasePayload): Promise<AtlasKnowledgeBase> {
    return this.requestJson<AtlasKnowledgeBase>(`/knowledge-bases/${encodeURIComponent(kbId)}`, {
      method: 'PATCH',
      body: { ...payload }
    })
  }

  public deleteKnowledgeBase(kbId: string): Promise<void> {
    return this.requestVoid(`/knowledge-bases/${encodeURIComponent(kbId)}`, {
      method: 'DELETE'
    })
  }

  public getIndexingStatus(kbId: string): Promise<AtlasIndexingStatus> {
    return this.requestJson<AtlasIndexingStatus>(`/knowledge-bases/${encodeURIComponent(kbId)}/indexing-status`)
  }

  public listSources(kbId: string, filters: AtlasListSourcesParams = {}): Promise<AtlasSourcePage> {
    const qs = buildQueryString({
      limit: filters.limit ?? 50,
      offset: filters.offset ?? 0,
      q: filters.q?.trim(),
      status: filters.status,
      type: filters.type
    })
    return this.requestJson<AtlasSourcePage>(`/knowledge-bases/${encodeURIComponent(kbId)}/sources${qs}`)
  }

  public async uploadFileSource(
    kbId: string,
    filePaths: string | readonly string[],
    limits?: AtlasClientLimits | null
  ): Promise<AtlasUploadItem[]> {
    const paths = Array.isArray(filePaths) ? filePaths : [filePaths]
    if (paths.length === 0) {
      throw new Error('At least one file path is required')
    }

    const maxBytes = limits?.max_file_size_mb ? limits.max_file_size_mb * 1024 * 1024 : null
    const formData = new FormData()

    for (const filePath of paths) {
      const data = await fs.readFile(filePath)
      if (maxBytes !== null && data.byteLength > maxBytes) {
        throw new AtlasApiError(
          `File "${path.basename(filePath)}" exceeds maximum allowed size of ${limits?.max_file_size_mb} MB`,
          413,
          'file_too_large'
        )
      }
      formData.append('files', new Blob([data]), path.basename(filePath))
    }

    return this.requestJson<AtlasUploadItem[]>(`/knowledge-bases/${encodeURIComponent(kbId)}/upload`, {
      method: 'POST',
      body: formData,
      timeoutMs: UPLOAD_TIMEOUT_MS
    })
  }

  public addUrlSource(kbId: string, payload: AtlasAddUrlPayload): Promise<AtlasUploadItem> {
    return this.requestJson<AtlasUploadItem>(`/knowledge-bases/${encodeURIComponent(kbId)}/sources`, {
      method: 'POST',
      body: {
        url: payload.url,
        type: payload.type ?? 'url',
        ...(payload.max_depth !== undefined ? { max_depth: payload.max_depth } : {}),
        ...(payload.max_pages !== undefined ? { max_pages: payload.max_pages } : {}),
        ...(payload.crawl_scope ? { crawl_scope: payload.crawl_scope } : {})
      }
    })
  }

  public addTextSource(kbId: string, title: string, text: string): Promise<AtlasUploadItem> {
    return this.requestJson<AtlasUploadItem>(`/knowledge-bases/${encodeURIComponent(kbId)}/manual-sources`, {
      method: 'POST',
      body: {
        title,
        markdown: text
      }
    })
  }

  public getManualSource(kbId: string, sourceId: string): Promise<AtlasManualSourceDetail> {
    return this.requestJson<AtlasManualSourceDetail>(
      `/knowledge-bases/${encodeURIComponent(kbId)}/manual-sources/${encodeURIComponent(sourceId)}`
    )
  }

  public updateManualSource(
    kbId: string,
    sourceId: string,
    patch: { title?: string; text?: string }
  ): Promise<AtlasManualSourceDetail> {
    return this.requestJson<AtlasManualSourceDetail>(
      `/knowledge-bases/${encodeURIComponent(kbId)}/manual-sources/${encodeURIComponent(sourceId)}`,
      {
        method: 'PATCH',
        body: {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.text !== undefined ? { markdown: patch.text } : {})
        }
      }
    )
  }

  public deleteSource(kbId: string, sourceId: string): Promise<void> {
    return this.requestVoid(`/knowledge-bases/${encodeURIComponent(kbId)}/sources/${encodeURIComponent(sourceId)}`, {
      method: 'DELETE'
    })
  }

  public reindexSource(kbId: string, sourceId: string): Promise<AtlasJob> {
    return this.requestJson<AtlasJob>(
      `/knowledge-bases/${encodeURIComponent(kbId)}/sources/${encodeURIComponent(sourceId)}/reindex`,
      { method: 'POST' }
    )
  }

  public retrieve(params: AtlasRetrieveParams): Promise<AtlasRetrieveResponse> {
    return this.requestJson<AtlasRetrieveResponse>('/retrieve', {
      method: 'POST',
      body: {
        query: params.query,
        ...(params.knowledgeBaseIds && params.knowledgeBaseIds.length > 0
          ? { knowledge_base_ids: [...params.knowledgeBaseIds] }
          : {}),
        mode: params.mode ?? 'quality',
        top_k: params.topK ?? 8
      }
    })
  }
}
