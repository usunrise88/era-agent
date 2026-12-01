import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'

import { showFailureToast } from '@renderer/components/failure/failureActions'
import { useDialogistAuth } from '@renderer/enterprise/dialogist/useDialogistAuth'
import { useOpenDialogistProduct } from '@renderer/enterprise/dialogist/useOpenDialogistProduct'
import { ipcApi } from '@renderer/ipc'
import { toast } from '@renderer/services/toast'
import { productPath, resolveDialogistPath } from '@shared/ai/dialogist'
import type {
  AtlasChunkingStrategy,
  AtlasCrawlScope,
  AtlasIndexingStatus,
  AtlasKnowledgeBase,
  AtlasKnowledgeBaseSummary,
  AtlasManualSourceDetail,
  AtlasOcrMode,
  AtlasSource,
  AtlasSourceStatus,
  AtlasSourceType,
  AtlasStatus
} from '@shared/ipc/schemas/atlas'

const INDEXING_POLL_INTERVAL_MS = 2500

export interface AtlasSourceFilters {
  q?: string
  status?: AtlasSourceStatus | 'all'
  type?: AtlasSourceType | 'all'
}

export function useAtlasKnowledge(selectedKbId?: string, sourceFilters: AtlasSourceFilters = {}) {
  const { t } = useTranslation()
  const {
    state: dialogistState,
    isLoading: isAuthLoading,
    isAuthorizing,
    pendingAction: authPendingAction,
    login,
    cancelLogin,
    refreshProvisioning
  } = useDialogistAuth(true)

  const [mutating, setMutating] = useState(false)
  const previousActiveJobsRef = useRef<number | null>(null)

  const isSignedIn = dialogistState?.phase === 'signed-in'
  const orgKey = `${dialogistState?.activeOrgId ?? ''}::${dialogistState?.provisioning?.atlas.base_url ?? ''}`
  const statusSwrKey = isSignedIn ? `atlas/status:${orgKey}` : null

  const {
    data: status,
    error: statusError,
    isLoading: isStatusLoading,
    mutate: mutateStatus
  } = useSWR<AtlasStatus>(statusSwrKey, () => ipcApi.request('atlas.status'), {
    shouldRetryOnError: false,
    revalidateOnFocus: false
  })

  const isAtlasConnected = Boolean(isSignedIn && status?.enabled)
  const kbsSwrKey = isAtlasConnected ? `atlas/kbs:${orgKey}` : null

  const {
    data: kbsPage,
    error: kbsError,
    isLoading: isKbsLoading,
    mutate: mutateKbs
  } = useSWR(kbsSwrKey, () => ipcApi.request('atlas.kb.list', { limit: 100, offset: 0 }), {
    shouldRetryOnError: false,
    revalidateOnFocus: false
  })

  const bases = useMemo<AtlasKnowledgeBaseSummary[]>(() => kbsPage?.items ?? [], [kbsPage])
  const selectedBase = useMemo<AtlasKnowledgeBaseSummary | undefined>(
    () => (selectedKbId ? bases.find((b) => b.id === selectedKbId) : bases[0]),
    [bases, selectedKbId]
  )
  const effectiveKbId = selectedBase?.id

  const sourcesSwrKey =
    isAtlasConnected && effectiveKbId
      ? [
          'atlas/sources',
          orgKey,
          effectiveKbId,
          sourceFilters.q?.trim() ?? '',
          sourceFilters.status ?? 'all',
          sourceFilters.type ?? 'all'
        ]
      : null

  const {
    data: sourcesPage,
    error: sourcesError,
    isLoading: isSourcesLoading,
    mutate: mutateSources
  } = useSWR(
    sourcesSwrKey,
    () =>
      ipcApi.request('atlas.sources.list', {
        kbId: effectiveKbId!,
        limit: 100,
        offset: 0,
        ...(sourceFilters.q?.trim() ? { q: sourceFilters.q.trim() } : {}),
        ...(sourceFilters.status && sourceFilters.status !== 'all' ? { status: sourceFilters.status } : {}),
        ...(sourceFilters.type && sourceFilters.type !== 'all' ? { type: sourceFilters.type } : {})
      }),
    {
      shouldRetryOnError: false,
      revalidateOnFocus: false
    }
  )

  const sources = useMemo<AtlasSource[]>(() => sourcesPage?.items ?? [], [sourcesPage])
  const hasInFlightSources = useMemo(
    () => sources.some((src) => src.status === 'pending' || src.status === 'processing'),
    [sources]
  )
  const shouldPollIndexing = Boolean(
    isAtlasConnected && effectiveKbId && ((selectedBase?.active_jobs ?? 0) > 0 || hasInFlightSources)
  )

  const indexingSwrKey = isAtlasConnected && effectiveKbId ? ['atlas/indexing', orgKey, effectiveKbId] : null
  const { data: indexingStatus, mutate: mutateIndexing } = useSWR<AtlasIndexingStatus>(
    indexingSwrKey,
    () => ipcApi.request('atlas.kb.indexing_status', { kbId: effectiveKbId! }),
    {
      shouldRetryOnError: false,
      revalidateOnFocus: false,
      refreshInterval: shouldPollIndexing ? INDEXING_POLL_INTERVAL_MS : 0
    }
  )

  useEffect(() => {
    if (!indexingStatus) return
    const prev = previousActiveJobsRef.current
    previousActiveJobsRef.current = indexingStatus.active_jobs
    if (prev !== null && prev > 0 && indexingStatus.active_jobs < prev) {
      void mutateSources()
      void mutateKbs()
    }
  }, [indexingStatus, mutateKbs, mutateSources])

  const refreshAll = useCallback(async () => {
    await Promise.all([mutateStatus(), mutateKbs(), mutateSources(), mutateIndexing()])
  }, [mutateIndexing, mutateKbs, mutateSources, mutateStatus])

  const createBase = useCallback(
    async (input: {
      name: string
      description?: string | null
      ocr_mode?: AtlasOcrMode
      chunking_strategy?: AtlasChunkingStrategy
    }): Promise<AtlasKnowledgeBase> => {
      setMutating(true)
      try {
        const created = await ipcApi.request('atlas.kb.create', input)
        await mutateKbs()
        toast.success(t('atlas.toast.kb_created'))
        return created
      } catch (err) {
        showFailureToast(err, { source: 'atlas', operation: t('atlas.error.save_failed') })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateKbs, t]
  )

  const updateBase = useCallback(
    async (
      kbId: string,
      patch: {
        name?: string
        description?: string | null
        active?: boolean
        ocr_mode?: AtlasOcrMode
        chunking_strategy?: AtlasChunkingStrategy
      }
    ): Promise<AtlasKnowledgeBase> => {
      setMutating(true)
      try {
        const updated = await ipcApi.request('atlas.kb.update', { kbId, ...patch })
        await mutateKbs()
        toast.success(t('atlas.toast.kb_updated'))
        return updated
      } catch (err) {
        showFailureToast(err, { source: 'atlas', operation: t('atlas.error.save_failed') })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateKbs, t]
  )

  const deleteBase = useCallback(
    async (kbId: string): Promise<void> => {
      setMutating(true)
      try {
        await ipcApi.request('atlas.kb.delete', { kbId })
        await mutateKbs()
        toast.success(t('atlas.toast.kb_deleted'))
      } catch (err) {
        showFailureToast(err, { source: 'atlas', operation: t('atlas.error.delete_failed') })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateKbs, t]
  )

  const uploadFiles = useCallback(
    async (kbId: string, filePaths: string[]): Promise<void> => {
      if (filePaths.length === 0) return
      setMutating(true)
      try {
        await ipcApi.request('atlas.sources.upload_files', { kbId, filePaths })
        await Promise.all([mutateSources(), mutateKbs(), mutateIndexing()])
        toast.success(t('atlas.toast.files_uploaded', { count: filePaths.length }))
      } catch (err) {
        showFailureToast(err, {
          source: 'atlas',
          operation: t('atlas.error.upload_failed'),
          retry: () => uploadFiles(kbId, filePaths)
        })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateIndexing, mutateKbs, mutateSources, t]
  )

  const addUrl = useCallback(
    async (
      kbId: string,
      input: {
        url: string
        type?: 'url' | 'sitemap' | 'crawl'
        max_depth?: number
        max_pages?: number
        crawl_scope?: AtlasCrawlScope
      }
    ): Promise<void> => {
      setMutating(true)
      try {
        await ipcApi.request('atlas.sources.add_url', { kbId, ...input })
        await Promise.all([mutateSources(), mutateKbs(), mutateIndexing()])
        toast.success(t('atlas.toast.url_added'))
      } catch (err) {
        showFailureToast(err, { source: 'atlas', operation: t('atlas.error.save_failed') })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateIndexing, mutateKbs, mutateSources, t]
  )

  const addText = useCallback(
    async (kbId: string, title: string, text: string): Promise<void> => {
      setMutating(true)
      try {
        await ipcApi.request('atlas.sources.add_text', { kbId, title, text })
        await Promise.all([mutateSources(), mutateKbs(), mutateIndexing()])
        toast.success(t('atlas.toast.note_added'))
      } catch (err) {
        showFailureToast(err, { source: 'atlas', operation: t('atlas.error.save_failed') })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateIndexing, mutateKbs, mutateSources, t]
  )

  const getText = useCallback((kbId: string, sourceId: string): Promise<AtlasManualSourceDetail> => {
    return ipcApi.request('atlas.sources.get_text', { kbId, sourceId })
  }, [])

  const updateText = useCallback(
    async (kbId: string, sourceId: string, patch: { title?: string; text?: string }): Promise<void> => {
      setMutating(true)
      try {
        await ipcApi.request('atlas.sources.update_text', { kbId, sourceId, ...patch })
        await Promise.all([mutateSources(), mutateKbs(), mutateIndexing()])
        toast.success(t('atlas.toast.note_updated'))
      } catch (err) {
        showFailureToast(err, { source: 'atlas', operation: t('atlas.error.save_failed') })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateIndexing, mutateKbs, mutateSources, t]
  )

  const deleteSource = useCallback(
    async (kbId: string, sourceId: string): Promise<void> => {
      setMutating(true)
      try {
        await ipcApi.request('atlas.sources.delete', { kbId, sourceId })
        await Promise.all([mutateSources(), mutateKbs(), mutateIndexing()])
        toast.success(t('atlas.toast.source_deleted'))
      } catch (err) {
        showFailureToast(err, { source: 'atlas', operation: t('atlas.error.delete_failed') })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateIndexing, mutateKbs, mutateSources, t]
  )

  const reindexSource = useCallback(
    async (kbId: string, sourceId: string): Promise<void> => {
      setMutating(true)
      try {
        await ipcApi.request('atlas.sources.reindex', { kbId, sourceId })
        await Promise.all([mutateSources(), mutateKbs(), mutateIndexing()])
        toast.success(t('atlas.toast.reindex_started'))
      } catch (err) {
        showFailureToast(err, {
          source: 'atlas',
          operation: t('atlas.error.reindex_failed'),
          retry: () => reindexSource(kbId, sourceId)
        })
        throw err
      } finally {
        setMutating(false)
      }
    },
    [mutateIndexing, mutateKbs, mutateSources, t]
  )

  const openDialogistProduct = useOpenDialogistProduct()
  const atlasProduct = dialogistState?.provisioning?.products.find((product) => product.id === 'atlas')
  /** A base's web page, or the list of bases, in an Era tab with the sign-in handed over. */
  const openWebUi = useCallback(
    (kbId?: string): void => {
      // `atlas.base_url` is the API's address, so only a listed product says where the pages are.
      if (!atlasProduct) {
        toast.error(t('atlas.error.open_failed'))
        return
      }
      const page = resolveDialogistPath(atlasProduct.url, kbId ? productPath('kb', kbId) : '/kbs')
      openDialogistProduct(atlasProduct, page ?? atlasProduct.url)
    },
    [atlasProduct, openDialogistProduct, t]
  )

  return {
    dialogistState,
    isAuthLoading,
    isAuthorizing,
    authPendingAction,
    login,
    cancelLogin,
    refreshProvisioning,
    status: status ?? null,
    statusError,
    isStatusLoading,
    bases,
    kbsError,
    isKbsLoading,
    selectedBase,
    sources,
    sourcesError,
    isSourcesLoading,
    indexingStatus: indexingStatus ?? null,
    mutating,
    refreshAll,
    createBase,
    updateBase,
    deleteBase,
    uploadFiles,
    addUrl,
    addText,
    getText,
    updateText,
    deleteSource,
    reindexSource,
    openWebUi
  }
}
