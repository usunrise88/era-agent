import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { AtlasApiClient, AtlasApiError, type AtlasFetchLike, AtlasNotConfiguredError } from '../AtlasApiClient'

describe('AtlasApiClient', () => {
  const tempFiles: string[] = []

  afterEach(async () => {
    await Promise.all(tempFiles.map((file) => fs.unlink(file).catch(() => undefined)))
    tempFiles.length = 0
  })

  it('uses dynamic baseUrl and aud=atlas Bearer token without X-API-Key or Cookie', async () => {
    let currentBase = 'https://atlas-eu.acme.internal/'
    const getToken = vi.fn(async () => 'jwt-atlas-1')
    const fetchFn = vi.fn<AtlasFetchLike>(
      async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'kb-1',
                domain_id: 'dom-1',
                name: 'HR Policies',
                description: null,
                status: 'active',
                active: true,
                chunking_strategy: 'flat',
                ocr_mode: 'digital',
                chunk_count: 42,
                created_at: '2026-11-28T10:00:00Z',
                updated_at: '2026-11-28T10:00:00Z',
                source_count: 3,
                sources_by_status: { ready: 3 },
                active_jobs: 0,
                indexing_progress_pct: 100,
                indexing_state: 'idle'
              }
            ],
            total: 1,
            limit: 100,
            offset: 0
          }),
          { status: 200 }
        )
    )

    const client = new AtlasApiClient({
      getBaseUrl: () => currentBase,
      getToken,
      fetchFn
    })

    const page1 = await client.listKnowledgeBases()
    expect(page1.items).toHaveLength(1)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url1, init1] = fetchFn.mock.calls[0]
    expect(url1).toBe('https://atlas-eu.acme.internal/api/v1/knowledge-bases?limit=100&offset=0')
    const headers1 = new Headers(init1?.headers)
    expect(headers1.get('authorization')).toBe('Bearer jwt-atlas-1')
    expect(headers1.get('x-api-key')).toBeNull()
    expect(headers1.get('cookie')).toBeNull()

    currentBase = 'https://atlas-us.globex.internal'
    await client.listKnowledgeBases({ active: true, q: 'ops' })
    const [url2] = fetchFn.mock.calls[1]
    expect(url2).toBe('https://atlas-us.globex.internal/api/v1/knowledge-bases?limit=100&offset=0&active=true&q=ops')
  })

  it('refreshes token once on 401 and does not retry on 403', async () => {
    const getToken = vi.fn().mockResolvedValueOnce('stale-atlas-jwt').mockResolvedValueOnce('fresh-atlas-jwt')
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'http_error', detail: 'Expired' }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'usr-1',
            username: 'anna@acme.test',
            role: 'member',
            domain_id: 'dom-1',
            auth_source: 'sso'
          }),
          { status: 200 }
        )
      )

    const client = new AtlasApiClient({
      getBaseUrl: () => 'https://atlas.acme.internal',
      getToken,
      fetchFn
    })

    const me = await client.getMe()
    expect(me.domain_id).toBe('dom-1')
    expect(getToken).toHaveBeenNthCalledWith(1, undefined)
    expect(getToken).toHaveBeenNthCalledWith(2, { forceRefresh: true })
    expect(new Headers((fetchFn.mock.calls[1] as [string, RequestInit])[1].headers).get('authorization')).toBe(
      'Bearer fresh-atlas-jwt'
    )

    const forbiddenFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'http_error', detail: 'Organization is not connected to Atlas' }), {
          status: 403
        })
    )
    const getToken2 = vi.fn(async () => 'jwt-2')
    const client2 = new AtlasApiClient({
      getBaseUrl: () => 'https://atlas.acme.internal',
      getToken: getToken2,
      fetchFn: forbiddenFetch
    })

    await expect(client2.getMe()).rejects.toMatchObject({
      name: 'AtlasApiError',
      status: 403,
      detail: 'Organization is not connected to Atlas'
    })
    expect(getToken2).toHaveBeenCalledTimes(1)
  })

  it('surfaces 409 source_exists cleanly on duplicate URL and throws AtlasNotConfiguredError when disabled', async () => {
    const disabledClient = new AtlasApiClient({
      getBaseUrl: () => null,
      getToken: async () => 'jwt'
    })
    await expect(disabledClient.getMe()).rejects.toBeInstanceOf(AtlasNotConfiguredError)

    const fetchFn = vi.fn<AtlasFetchLike>(
      async () =>
        new Response(
          JSON.stringify({
            error: 'source_exists',
            detail: 'This URL is already registered in this knowledge base'
          }),
          { status: 409 }
        )
    )
    const client = new AtlasApiClient({
      getBaseUrl: () => 'https://atlas.acme.internal',
      getToken: async () => 'jwt',
      fetchFn
    })

    let caught: unknown
    try {
      await client.addUrlSource('kb-1', { url: 'https://docs.acme.internal/guide' })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(AtlasApiError)
    expect(caught).toMatchObject({
      status: 409,
      code: 'source_exists',
      message: 'This URL is already registered in this knowledge base'
    })
  })

  it('calls POST /api/v1/retrieve with citation fields and uploads multipart files with size guard', async () => {
    const tmpPath = path.join(os.tmpdir(), `atlas-upload-${Date.now()}.md`)
    tempFiles.push(tmpPath)
    await fs.writeFile(tmpPath, '# Handbook\n\nContent', 'utf8')

    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/upload')) {
        expect(init?.body).toBeInstanceOf(FormData)
        const form = init?.body as FormData
        expect(form.getAll('files')).toHaveLength(1)
        return new Response(JSON.stringify([{ source_id: 'src-1', job_id: 'job-1', task_id: 'task-1' }]), {
          status: 202
        })
      }

      expect(url).toBe('https://atlas.acme.internal/api/v1/retrieve')
      const body = JSON.parse(String(init?.body))
      expect(body).toEqual({
        query: 'travel policy',
        knowledge_base_ids: ['kb-1'],
        mode: 'quality',
        top_k: 6
      })
      return new Response(
        JSON.stringify({
          results: [
            {
              text: 'Submit travel request 5 days before departure.',
              score: 0.94,
              source_id: 'src-1',
              knowledge_base_id: 'kb-1',
              knowledge_base_name: 'HR Policies',
              source_type: 'url',
              content_type: 'webpage',
              title: 'Business Trips',
              section: 'Deadlines',
              uri: 'https://wiki.acme.ru/trips',
              source_url: 'https://wiki.acme.ru/trips'
            }
          ],
          count: 1,
          latency_ms: 85,
          mode: 'quality',
          cache_hit: false
        }),
        { status: 200 }
      )
    })

    const client = new AtlasApiClient({
      getBaseUrl: () => 'https://atlas.acme.internal',
      getToken: async () => 'jwt',
      fetchFn
    })

    const uploaded = await client.uploadFileSource('kb-1', [tmpPath], {
      max_file_size_mb: 10,
      max_sources_per_domain: 100,
      default_top_k: 8,
      default_ocr_mode: 'digital',
      supported_extensions: ['.md']
    })
    expect(uploaded[0].source_id).toBe('src-1')

    const retrieved = await client.retrieve({
      query: 'travel policy',
      knowledgeBaseIds: ['kb-1'],
      mode: 'quality',
      topK: 6
    })
    expect(retrieved.results[0]).toMatchObject({
      knowledge_base_name: 'HR Policies',
      source_type: 'url',
      source_url: 'https://wiki.acme.ru/trips',
      score: 0.94
    })
  })
})
