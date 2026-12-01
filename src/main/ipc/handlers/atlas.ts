import { application } from '@application'
import { AtlasApiError, AtlasNotConfiguredError } from '@main/enterprise/atlas/AtlasApiClient'
import { IpcError, IpcErrorCode } from '@shared/ipc/errors/IpcError'
import type { atlasRequestSchemas } from '@shared/ipc/schemas/atlas'
import type { IpcHandlersFor } from '@shared/ipc/types'
import { classifyFailure } from '@shared/utils/failure'

function getAtlasService() {
  const service = application.getOptional('AtlasKnowledgeService')
  if (!service) {
    throw new IpcError(IpcErrorCode.INTERNAL, 'Atlas knowledge integration is disabled for this brand')
  }
  return service
}

function toIpcError(error: unknown): never {
  if (error instanceof IpcError) {
    throw error
  }
  if (error instanceof AtlasNotConfiguredError) {
    throw new IpcError(IpcErrorCode.INTERNAL, error.message, { code: 'atlas_not_configured' })
  }
  if (error instanceof AtlasApiError) {
    const ipcCode =
      error.status === 400 || error.status === 422 ? IpcErrorCode.VALIDATION_FAILED : IpcErrorCode.INTERNAL
    throw new IpcError(ipcCode, error.message, {
      status: error.status,
      code: error.code,
      ...(error.retryAfterSeconds !== null ? { retryAfterSeconds: error.retryAfterSeconds } : {})
    })
  }
  // Statuses, error names and causes are lost over IPC, so the kind is named here.
  throw new IpcError(IpcErrorCode.INTERNAL, error instanceof Error ? error.message : String(error), {
    failure: classifyFailure(error, 'atlas')
  })
}

async function runAtlas<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    toIpcError(error)
  }
}

export const atlasHandlers: IpcHandlersFor<typeof atlasRequestSchemas> = {
  'atlas.status': async () => runAtlas(() => getAtlasService().getStatus()),
  'atlas.get_me': async () => runAtlas(() => getAtlasService().getMe()),
  'atlas.kb.list': async (input) => runAtlas(() => getAtlasService().listKnowledgeBases(input)),
  'atlas.kb.create': async (input) => runAtlas(() => getAtlasService().createKnowledgeBase(input)),
  'atlas.kb.update': async ({ kbId, ...patch }) => runAtlas(() => getAtlasService().updateKnowledgeBase(kbId, patch)),
  'atlas.kb.delete': async ({ kbId }) => runAtlas(() => getAtlasService().deleteKnowledgeBase(kbId)),
  'atlas.kb.indexing_status': async ({ kbId }) => runAtlas(() => getAtlasService().getIndexingStatus(kbId)),
  'atlas.sources.list': async ({ kbId, ...filters }) => runAtlas(() => getAtlasService().listSources(kbId, filters)),
  'atlas.sources.upload_files': async ({ kbId, filePaths }) =>
    runAtlas(() => getAtlasService().uploadFileSources(kbId, filePaths)),
  'atlas.sources.add_url': async ({ kbId, ...payload }) =>
    runAtlas(() => getAtlasService().addUrlSource(kbId, payload)),
  'atlas.sources.add_text': async ({ kbId, title, text }) =>
    runAtlas(() => getAtlasService().addTextSource(kbId, title, text)),
  'atlas.sources.get_text': async ({ kbId, sourceId }) =>
    runAtlas(() => getAtlasService().getTextSource(kbId, sourceId)),
  'atlas.sources.update_text': async ({ kbId, sourceId, ...patch }) =>
    runAtlas(() => getAtlasService().updateTextSource(kbId, sourceId, patch)),
  'atlas.sources.delete': async ({ kbId, sourceId }) => runAtlas(() => getAtlasService().deleteSource(kbId, sourceId)),
  'atlas.sources.reindex': async ({ kbId, sourceId }) =>
    runAtlas(() => getAtlasService().reindexSource(kbId, sourceId)),
  'atlas.retrieve': async (input) => runAtlas(() => getAtlasService().retrieve(input)),
  'atlas.open_webui': async (input) => runAtlas(() => getAtlasService().openWebUi(input?.kbId))
}
