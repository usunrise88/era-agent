import { v4 as uuidv4 } from 'uuid'

import { cacheService } from '@data/CacheService'
import { loggerService } from '@logger'
import { ipcApi } from '@renderer/ipc'
import type { CacheKnowledgeUpload } from '@shared/data/cache/cacheValueTypes'
import type { AtlasClientLimits, AtlasSource } from '@shared/ipc/schemas/atlas'
import { classifyFailure, type FailureKind } from '@shared/utils/failure'

const logger = loggerService.withContext('AtlasKnowledgeUpload')

export type AtlasFileRejection = 'unsupported' | 'too_large'

/** `.pdf` and `PDF` both read as `pdf`. */
const bare = (extension: string) => extension.replace(/^\./, '').toLowerCase()

export function atlasFormats(limits: AtlasClientLimits | null | undefined): string[] {
  return (limits?.supported_extensions ?? []).map((extension) => bare(extension).toUpperCase())
}

/** Why Atlas would refuse the file; `null` when its advertised limits allow it. A size of 0 is unknown. */
export function rejectAtlasFile(
  file: { name: string; size: number },
  limits: AtlasClientLimits | null | undefined
): AtlasFileRejection | null {
  const supported = (limits?.supported_extensions ?? []).map(bare)
  const extension = file.name.includes('.') ? bare(file.name.slice(file.name.lastIndexOf('.'))) : ''
  if (supported.length && !supported.includes(extension)) return 'unsupported'
  if (limits?.max_file_size_mb && file.size > limits.max_file_size_mb * 1024 * 1024) return 'too_large'
  return null
}

/** An indexing job fails on the server, so only Atlas's own reasons are named. */
export function indexingFailureKind(message: string): FailureKind {
  const kind = classifyFailure(message, 'atlas')
  return kind.startsWith('atlas_') ? kind : 'unknown'
}

/**
 * Where an accepted file stands, from the base's sources. A zip has one source per document, so the
 * file is indexing until all of them settle and failed if any did.
 */
export function readUploadProgress(
  sourceIds: readonly string[],
  sources: readonly AtlasSource[]
): { state: 'indexing' | 'ready' } | { state: 'error'; error?: string } {
  const own = sourceIds.map((id) => sources.find((source) => source.id === id))
  if (own.some((source) => source?.status === 'pending' || source?.status === 'processing')) {
    return { state: 'indexing' }
  }
  const failed = own.find((source) => source?.status === 'error')
  if (failed) return { state: 'error', error: failed.error_message ?? undefined }
  // Gone from the base before it settled: somebody deleted it.
  return own.some((source) => !source) ? { state: 'error' } : { state: 'ready' }
}

export const uploadCacheKey = (sessionId: string) => `agent.knowledge_upload.${sessionId}` as const

function change(sessionId: string, next: (uploads: CacheKnowledgeUpload[]) => CacheKnowledgeUpload[]): void {
  const key = uploadCacheKey(sessionId)
  cacheService.set(key, next(cacheService.get(key) ?? []))
}

export function updateUpload(sessionId: string, uploadId: string, patch: Partial<CacheKnowledgeUpload>): void {
  change(sessionId, (uploads) => uploads.map((upload) => (upload.id === uploadId ? { ...upload, ...patch } : upload)))
}

export function dismissUpload(sessionId: string, uploadId: string): void {
  change(sessionId, (uploads) => uploads.filter((upload) => upload.id !== uploadId))
}

/**
 * Send chat files to a knowledge base. Progress lives in the cache, so it outlasts the composer.
 * One at a time: each file is read whole into memory, and each then fails or succeeds on its own.
 */
export async function addFilesToKnowledgeBase(
  sessionId: string,
  base: { id: string; name: string },
  files: ReadonlyArray<{ path: string; name: string }>
): Promise<void> {
  const queued = files.map((file) => ({
    path: file.path,
    upload: { id: uuidv4(), fileName: file.name, baseId: base.id, baseName: base.name, state: 'uploading' as const }
  }))
  change(sessionId, (uploads) => [...uploads, ...queued.map(({ upload }) => upload)])

  for (const { path, upload } of queued) {
    try {
      const items = await ipcApi.request('atlas.sources.upload_files', { kbId: base.id, filePaths: [path] })
      updateUpload(sessionId, upload.id, { state: 'indexing', sourceIds: items.map((item) => item.source_id) })
    } catch (error) {
      logger.warn('Failed to add a chat file to a knowledge base', error as Error)
      updateUpload(sessionId, upload.id, {
        state: 'error',
        error: error instanceof Error ? error.message : String(error),
        // Named now: the status and code of the answer are not kept with the row.
        failure: classifyFailure(error, 'atlas')
      })
    }
  }
}
