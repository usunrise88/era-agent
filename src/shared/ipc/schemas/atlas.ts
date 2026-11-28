import * as z from 'zod'

import { defineRoute } from '../define'

export const atlasOcrModeSchema = z.enum(['digital', 'ocr_standard', 'ocr_vlm'])
export type AtlasOcrMode = z.infer<typeof atlasOcrModeSchema>

export const atlasChunkingStrategySchema = z.enum(['flat', 'parent_child'])
export type AtlasChunkingStrategy = z.infer<typeof atlasChunkingStrategySchema>

export const atlasIndexingStateSchema = z.enum(['idle', 'indexing', 'error'])
export type AtlasIndexingState = z.infer<typeof atlasIndexingStateSchema>

export const atlasSourceTypeSchema = z.enum(['file', 'url', 'sitemap', 'crawl', 'manual', 'connector'])
export type AtlasSourceType = z.infer<typeof atlasSourceTypeSchema>

export const atlasSourceStatusSchema = z.enum(['pending', 'processing', 'ready', 'error', 'stale'])
export type AtlasSourceStatus = z.infer<typeof atlasSourceStatusSchema>

export const atlasRetrieveModeSchema = z.enum(['fast', 'quality'])
export type AtlasRetrieveMode = z.infer<typeof atlasRetrieveModeSchema>

export const atlasCrawlScopeSchema = z.enum(['same_domain', 'subdomains', 'all_domains'])
export type AtlasCrawlScope = z.infer<typeof atlasCrawlScopeSchema>

export const atlasClientLimitsSchema = z.object({
  max_file_size_mb: z.number(),
  max_sources_per_domain: z.number(),
  default_top_k: z.number(),
  default_ocr_mode: z.string(),
  supported_extensions: z.array(z.string())
})
export type AtlasClientLimits = z.infer<typeof atlasClientLimitsSchema>

export const atlasMeSchema = z.object({
  id: z.string(),
  username: z.string(),
  role: z.string(),
  domain_id: z.string(),
  auth_source: z.string(),
  org: z
    .object({
      id: z.string(),
      slug: z.string()
    })
    .nullable()
    .optional(),
  actor: z.string().nullable().optional(),
  acting_client: z.string().nullable().optional(),
  limits: atlasClientLimitsSchema.nullable().optional()
})
export type AtlasMe = z.infer<typeof atlasMeSchema>

export const atlasKnowledgeBaseSchema = z.object({
  id: z.string(),
  domain_id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  status: z.string(),
  active: z.boolean(),
  collection_name: z.string().optional(),
  is_shared: z.boolean().optional(),
  chunking_strategy: z.string(),
  ocr_mode: z.string(),
  chunk_count: z.number(),
  cache_enabled: z.boolean().nullable().optional(),
  cache_ttl_seconds: z.number().nullable().optional(),
  hype_enabled: z.boolean().optional(),
  graph_enabled: z.boolean().optional(),
  graph_extraction_mode: z.string().nullable().optional(),
  retrieval_options: z.record(z.string(), z.unknown()).nullable().optional(),
  created_at: z.string(),
  updated_at: z.string()
})
export type AtlasKnowledgeBase = z.infer<typeof atlasKnowledgeBaseSchema>

export const atlasKnowledgeBaseSummarySchema = atlasKnowledgeBaseSchema.extend({
  source_count: z.number(),
  sources_by_status: z.record(z.string(), z.number()),
  active_jobs: z.number(),
  indexing_progress_pct: z.number(),
  indexing_state: atlasIndexingStateSchema
})
export type AtlasKnowledgeBaseSummary = z.infer<typeof atlasKnowledgeBaseSummarySchema>

export const atlasSourceSchema = z.object({
  id: z.string(),
  knowledge_base_id: z.string(),
  type: z.string(),
  uri: z.string(),
  object_key: z.string().nullable().optional(),
  status: z.string(),
  chunk_count: z.number(),
  content_hash: z.string().nullable().optional(),
  error_message: z.string().nullable().optional(),
  last_indexed_at: z.string().nullable().optional(),
  schedule_cron: z.string().nullable().optional(),
  next_crawl_at: z.string().nullable().optional(),
  crawl_depth: z.number().nullable().optional(),
  max_pages: z.number().nullable().optional(),
  crawl_scope: z.string().nullable().optional(),
  connector_type: z.string().nullable().optional(),
  parent_source_id: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string()
})
export type AtlasSource = z.infer<typeof atlasSourceSchema>

export const atlasManualSourceDetailSchema = atlasSourceSchema.extend({
  markdown: z.string(),
  chunk_layout: z.unknown().nullable().optional()
})
export type AtlasManualSourceDetail = z.infer<typeof atlasManualSourceDetailSchema>

export const atlasUploadItemSchema = z.object({
  source_id: z.string(),
  job_id: z.string(),
  task_id: z.string()
})
export type AtlasUploadItem = z.infer<typeof atlasUploadItemSchema>

export const atlasJobSchema = z.object({
  id: z.string(),
  type: z.string(),
  knowledge_base_id: z.string().nullable().optional(),
  source_id: z.string().nullable().optional(),
  status: z.string(),
  progress: z.number().nullable().optional(),
  error_message: z.string().nullable().optional(),
  started_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional()
})
export type AtlasJob = z.infer<typeof atlasJobSchema>

export const atlasIndexingStatusSchema = z.object({
  knowledge_base_id: z.string(),
  total_sources: z.number(),
  sources_by_status: z.record(z.string(), z.number()),
  progress_pct: z.number(),
  active_jobs: z.number(),
  errors: z.array(
    z.object({
      id: z.string(),
      uri: z.string(),
      error_message: z.string().nullable().optional()
    })
  )
})
export type AtlasIndexingStatus = z.infer<typeof atlasIndexingStatusSchema>

export const atlasRetrievedChunkSchema = z.object({
  text: z.string(),
  score: z.number(),
  source_id: z.string(),
  knowledge_base_id: z.string(),
  knowledge_base_name: z.string().nullable().optional(),
  source_type: z.string().nullable().optional(),
  content_type: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  section: z.string().nullable().optional(),
  uri: z.string().nullable().optional(),
  source_url: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional()
})
export type AtlasRetrievedChunk = z.infer<typeof atlasRetrievedChunkSchema>

export const atlasRetrieveResponseSchema = z.object({
  results: z.array(atlasRetrievedChunkSchema),
  count: z.number(),
  latency_ms: z.number(),
  mode: z.string(),
  cache_hit: z.boolean(),
  retrieval_timings: z.record(z.string(), z.number()).nullable().optional()
})
export type AtlasRetrieveResponse = z.infer<typeof atlasRetrieveResponseSchema>

export const atlasStatusSchema = z.strictObject({
  enabled: z.boolean(),
  signedIn: z.boolean(),
  baseUrl: z.string().nullable(),
  domainId: z.string().nullable(),
  orgName: z.string().nullable(),
  limits: atlasClientLimitsSchema.nullable(),
  error: z.string().nullable().optional()
})
export type AtlasStatus = z.infer<typeof atlasStatusSchema>

export interface AtlasCitation {
  index: number
  title: string
  section: string | null
  knowledgeBaseId: string | null
  knowledgeBaseName: string | null
  sourceId: string | null
  sourceType: string | null
  sourceUrl: string | null
  uri: string | null
  score: number
  snippet: string
}

function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number(),
    limit: z.number(),
    offset: z.number()
  })
}

export const atlasKnowledgeBasePageSchema = pageSchema(atlasKnowledgeBaseSummarySchema)
export type AtlasKnowledgeBasePage = z.infer<typeof atlasKnowledgeBasePageSchema>

export const atlasSourcePageSchema = pageSchema(atlasSourceSchema)
export type AtlasSourcePage = z.infer<typeof atlasSourcePageSchema>

export const atlasRequestSchemas = {
  'atlas.status': defineRoute({
    input: z.void(),
    output: atlasStatusSchema
  }),
  'atlas.get_me': defineRoute({
    input: z.void(),
    output: atlasMeSchema
  }),
  'atlas.kb.list': defineRoute({
    input: z
      .strictObject({
        active: z.boolean().optional(),
        q: z.string().optional(),
        limit: z.number().int().min(1).max(500).optional(),
        offset: z.number().int().min(0).optional()
      })
      .optional(),
    output: atlasKnowledgeBasePageSchema
  }),
  'atlas.kb.create': defineRoute({
    input: z.strictObject({
      name: z.string().trim().min(1),
      description: z.string().nullable().optional(),
      ocr_mode: atlasOcrModeSchema.optional(),
      chunking_strategy: atlasChunkingStrategySchema.optional()
    }),
    output: atlasKnowledgeBaseSchema
  }),
  'atlas.kb.update': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      name: z.string().trim().min(1).optional(),
      description: z.string().nullable().optional(),
      active: z.boolean().optional(),
      ocr_mode: atlasOcrModeSchema.optional(),
      chunking_strategy: atlasChunkingStrategySchema.optional()
    }),
    output: atlasKnowledgeBaseSchema
  }),
  'atlas.kb.delete': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1)
    }),
    output: z.void()
  }),
  'atlas.kb.indexing_status': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1)
    }),
    output: atlasIndexingStatusSchema
  }),
  'atlas.sources.list': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      q: z.string().optional(),
      status: atlasSourceStatusSchema.optional(),
      type: atlasSourceTypeSchema.optional(),
      limit: z.number().int().min(1).max(500).optional(),
      offset: z.number().int().min(0).optional()
    }),
    output: atlasSourcePageSchema
  }),
  'atlas.sources.upload_files': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      filePaths: z.array(z.string().min(1)).min(1)
    }),
    output: z.array(atlasUploadItemSchema)
  }),
  'atlas.sources.add_url': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      url: z.string().trim().min(1),
      type: z.enum(['url', 'sitemap', 'crawl']).optional(),
      max_depth: z.number().int().min(1).max(20).optional(),
      max_pages: z.number().int().min(1).max(100_000).optional(),
      crawl_scope: atlasCrawlScopeSchema.optional()
    }),
    output: atlasUploadItemSchema
  }),
  'atlas.sources.add_text': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      title: z.string().trim().min(1),
      text: z.string().min(1)
    }),
    output: atlasUploadItemSchema
  }),
  'atlas.sources.get_text': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      sourceId: z.string().min(1)
    }),
    output: atlasManualSourceDetailSchema
  }),
  'atlas.sources.update_text': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      sourceId: z.string().min(1),
      title: z.string().trim().min(1).optional(),
      text: z.string().min(1).optional()
    }),
    output: atlasManualSourceDetailSchema
  }),
  'atlas.sources.delete': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      sourceId: z.string().min(1)
    }),
    output: z.void()
  }),
  'atlas.sources.reindex': defineRoute({
    input: z.strictObject({
      kbId: z.string().min(1),
      sourceId: z.string().min(1)
    }),
    output: atlasJobSchema
  }),
  'atlas.retrieve': defineRoute({
    input: z.strictObject({
      query: z.string().trim().min(1),
      knowledgeBaseIds: z.array(z.string().min(1)).optional(),
      mode: atlasRetrieveModeSchema.optional(),
      topK: z.number().int().min(1).max(100).optional()
    }),
    output: atlasRetrieveResponseSchema
  }),
  'atlas.open_webui': defineRoute({
    input: z
      .strictObject({
        kbId: z.string().min(1).optional()
      })
      .optional(),
    output: z.void()
  })
}
