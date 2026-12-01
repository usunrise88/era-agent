import {
  CheckCircle,
  CloudXmark,
  Database,
  EditPencil,
  Globe,
  Link,
  Lock,
  Notes,
  OpenNewWindow,
  Page,
  Plus,
  Refresh,
  Search,
  Trash,
  Upload,
  WarningTriangle
} from 'iconoir-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Badge,
  Button,
  ConfirmDialog,
  Input,
  Progress,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton
} from '@cherrystudio/ui'
import { cn } from '@cherrystudio/ui/lib/utils'
import { openConnectionCheck, showFailureToast } from '@renderer/components/failure/failureActions'
import { FailureLine } from '@renderer/components/failure/FailureLine'
import { FailureNotice } from '@renderer/components/failure/FailureNotice'
import { Navbar, NavbarCenter } from '@renderer/components/Navbar'
import { toast } from '@renderer/services/toast'
import type {
  AtlasIndexingState,
  AtlasKnowledgeBaseSummary,
  AtlasSource,
  AtlasSourceStatus,
  AtlasSourceType
} from '@shared/ipc/schemas/atlas'

import { AtlasAgentsDialog } from './AtlasAgentsDialog'
import { AtlasKbDialog, AtlasNoteDialog, AtlasUrlDialog } from './AtlasDialogs'
import { indexingFailureKind } from './knowledgeUpload'
import { useAtlasKnowledge } from './useAtlasKnowledge'

export interface AtlasKnowledgePageProps {
  baseId?: string
  onBaseIdChange: (baseId?: string) => void
}

function renderIndexingBadge(
  state: AtlasIndexingState,
  progressPct: number,
  t: (key: string, opts?: Record<string, unknown>) => string
) {
  if (state === 'indexing') {
    return (
      <Badge variant="outline" className="gap-1 border-info-border bg-info-subtle text-info-subtle-foreground">
        <Refresh className="size-3 animate-spin" aria-hidden />
        {t('atlas.indexing.in_progress', { pct: Math.round(progressPct) })}
      </Badge>
    )
  }
  if (state === 'error') {
    return (
      <Badge variant="outline" className="gap-1 border-error-border bg-error-subtle text-error-subtle-foreground">
        <WarningTriangle className="size-3" aria-hidden />
        {t('atlas.indexing.error')}
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="gap-1 border-success-border bg-success-subtle text-success-subtle-foreground">
      <CheckCircle className="size-3" aria-hidden />
      {t('atlas.indexing.ready')}
    </Badge>
  )
}

function renderSourceIcon(type: string) {
  if (type === 'url' || type === 'sitemap' || type === 'crawl') {
    return <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />
  }
  if (type === 'manual') {
    return <Notes className="size-4 shrink-0 text-muted-foreground" aria-hidden />
  }
  return <Page className="size-4 shrink-0 text-muted-foreground" aria-hidden />
}

function renderSourceStatusBadge(status: string, t: (key: string) => string) {
  if (status === 'ready') {
    return (
      <Badge variant="outline" className="border-success-border bg-success-subtle text-success-subtle-foreground">
        {t('atlas.source_status.ready')}
      </Badge>
    )
  }
  if (status === 'error') {
    return (
      <Badge variant="outline" className="border-error-border bg-error-subtle text-error-subtle-foreground">
        {t('atlas.source_status.error')}
      </Badge>
    )
  }
  if (status === 'stale') {
    return (
      <Badge variant="outline" className="border-warning-border bg-warning-subtle text-warning-subtle-foreground">
        {t('atlas.source_status.stale')}
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="gap-1 border-info-border bg-info-subtle text-info-subtle-foreground">
      <Refresh className="size-3 animate-spin" aria-hidden />
      {t('atlas.source_status.processing')}
    </Badge>
  )
}

/** Why a source was not indexed: Atlas's reason in words, its own text under Details. */
function SourceFailure({ message }: { message: string }) {
  const { t } = useTranslation()
  const kind = indexingFailureKind(message)
  return (
    <FailureLine
      className="mt-1"
      title={t(kind === 'unknown' ? 'atlas.error.indexing_failed' : `failure.${kind}.title`)}
      hint={t(kind === 'unknown' ? 'atlas.error.indexing_hint' : `failure.${kind}.hint`)}
      details={message}
    />
  )
}

export default function AtlasKnowledgePage({ baseId, onBaseIdChange }: AtlasKnowledgePageProps) {
  const { t } = useTranslation()
  const [kbSearch, setKbSearch] = useState('')
  const [sourceSearch, setSourceSearch] = useState('')
  const [sourceStatusFilter, setSourceStatusFilter] = useState<AtlasSourceStatus | 'all'>('all')
  const [sourceTypeFilter, setSourceTypeFilter] = useState<AtlasSourceType | 'all'>('all')

  const [kbDialogOpen, setKbDialogOpen] = useState(false)
  const [editingBase, setEditingBase] = useState<AtlasKnowledgeBaseSummary | null>(null)
  const [urlDialogOpen, setUrlDialogOpen] = useState(false)
  const [agentsDialogOpen, setAgentsDialogOpen] = useState(false)
  const [noteDialogOpen, setNoteDialogOpen] = useState(false)
  const [editingNote, setEditingNote] = useState<{ sourceId: string; title: string; text: string } | null>(null)
  const [confirmDeleteBase, setConfirmDeleteBase] = useState<AtlasKnowledgeBaseSummary | null>(null)
  const [confirmDeleteSource, setConfirmDeleteSource] = useState<AtlasSource | null>(null)

  const {
    dialogistState,
    isAuthLoading,
    isAuthorizing,
    authPendingAction,
    login,
    cancelLogin,
    refreshProvisioning,
    status,
    statusError,
    isStatusLoading,
    bases,
    kbsError,
    isKbsLoading,
    selectedBase,
    sources,
    sourcesError,
    isSourcesLoading,
    indexingStatus,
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
  } = useAtlasKnowledge(baseId, {
    q: sourceSearch,
    status: sourceStatusFilter,
    type: sourceTypeFilter
  })

  const filteredBases = useMemo(() => {
    const q = kbSearch.trim().toLowerCase()
    if (!q) return bases
    return bases.filter((b) => b.name.toLowerCase().includes(q) || (b.description?.toLowerCase().includes(q) ?? false))
  }, [bases, kbSearch])

  const handlePickAndUploadFiles = useCallback(async () => {
    if (!selectedBase) return
    const extensions = (status?.limits?.supported_extensions ?? [])
      .map((ext) => ext.replace(/^\./, '').toLowerCase())
      .filter(Boolean)

    const selected = await window.api.file.select({
      properties: ['openFile', 'multiSelections'],
      ...(extensions.length > 0 ? { filters: [{ name: 'Atlas Documents', extensions }] } : {})
    })
    if (!selected?.length) return

    const filePaths = selected.map((item) => item.path).filter(Boolean)
    if (filePaths.length === 0) return

    const maxBytes = status?.limits?.max_file_size_mb ? status.limits.max_file_size_mb * 1024 * 1024 : null
    if (maxBytes !== null) {
      const oversized = selected.find((item) => typeof item.size === 'number' && item.size > maxBytes)
      if (oversized) {
        toast.error(
          t('atlas.error.file_too_large', {
            name: oversized.origin_name || oversized.name,
            maxMb: status?.limits?.max_file_size_mb
          })
        )
        return
      }
    }

    await uploadFiles(selectedBase.id, filePaths)
  }, [selectedBase, status?.limits, t, uploadFiles])

  const handleEditManualSource = useCallback(
    async (source: AtlasSource) => {
      if (!selectedBase) return
      try {
        const detail = await getText(selectedBase.id, source.id)
        setEditingNote({
          sourceId: source.id,
          title: detail.uri,
          text: detail.markdown
        })
        setNoteDialogOpen(true)
      } catch (err) {
        showFailureToast(err, { source: 'atlas', operation: t('atlas.error.open_failed') })
      }
    },
    [getText, selectedBase, t]
  )

  const renderShell = (content: React.ReactNode) => (
    <div data-ui="knowledge.view" data-testid="atlas-knowledge-page" className="flex min-h-0 flex-1 flex-col">
      <Navbar>
        <NavbarCenter className="border-r-0">{t('knowledge.title')}</NavbarCenter>
      </Navbar>
      <div className="flex h-[calc(100vh-var(--navbar-height))] min-h-0 flex-1 overflow-hidden">{content}</div>
    </div>
  )

  if (isAuthLoading || (dialogistState?.phase === 'signed-in' && isStatusLoading && !status)) {
    return renderShell(
      <div className="flex flex-1 flex-col gap-4 p-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-32 w-full rounded-xl" />
      </div>
    )
  }

  if (!dialogistState || dialogistState.phase !== 'signed-in') {
    return renderShell(
      <div className="flex flex-1 items-center justify-center p-6" data-testid="atlas-signed-out">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-border-subtle bg-card/80 p-7 text-center shadow-sm backdrop-blur">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-border-subtle bg-background">
            <Lock className="size-6 text-foreground" aria-hidden />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-foreground">{t('atlas.auth.signed_out_title')}</h2>
            <p className="text-sm text-muted-foreground">{t('atlas.auth.signed_out_description')}</p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <Button type="button" loading={isAuthorizing} onClick={() => void login()}>
              {t(isAuthorizing ? 'dialogist.auth.signing_in' : 'dialogist.auth.sign_in_button')}
            </Button>
            {isAuthorizing ? (
              <Button
                type="button"
                variant="outline"
                disabled={authPendingAction === 'cancel'}
                onClick={() => void cancelLogin()}>
                {t('common.cancel')}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  if (!status?.enabled) {
    const orgName = status?.orgName ?? dialogistState.provisioning?.profile.active_org?.name
    return renderShell(
      <div className="flex flex-1 items-center justify-center p-6" data-testid="atlas-disabled">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-border-subtle bg-card/80 p-7 text-center shadow-sm backdrop-blur">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-border-subtle bg-background">
            <CloudXmark className="size-6 text-muted-foreground" aria-hidden />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-foreground">{t('atlas.disabled.title')}</h2>
            <p className="text-sm text-muted-foreground">
              {orgName
                ? t('atlas.disabled.description_org', { org: orgName })
                : t('atlas.disabled.description_generic')}
            </p>
          </div>
          {status?.error ? <FailureNotice error={status.error} source="atlas" /> : null}
          <div className="flex items-center justify-center gap-2">
            <Button type="button" variant="outline" onClick={() => void refreshProvisioning()}>
              <Refresh className="size-4" aria-hidden />
              {t('dialogist.provisioning.refresh')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => void openConnectionCheck()}>
              {t('connection_check.action.open')}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  // A failed read otherwise looks like an empty base.
  const loadError: unknown = statusError ?? status.error ?? kbsError ?? sourcesError

  return (
    <>
      {renderShell(
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside className="flex w-[280px] shrink-0 flex-col border-r border-border-subtle bg-background/50">
            <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <Database className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="truncate text-sm font-medium text-foreground">{t('atlas.sidebar.title')}</span>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('atlas.actions.refresh')}
                  onClick={() => void refreshAll()}>
                  <Refresh className={cn('size-4', isKbsLoading && 'animate-spin')} aria-hidden />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('atlas.actions.create_kb')}
                  onClick={() => {
                    setEditingBase(null)
                    setKbDialogOpen(true)
                  }}>
                  <Plus className="size-4" aria-hidden />
                </Button>
              </div>
            </div>

            <div className="p-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
                <Input
                  value={kbSearch}
                  onChange={(e) => setKbSearch(e.target.value)}
                  placeholder={t('atlas.sidebar.search_placeholder')}
                  className="h-8 pl-8 text-xs"
                />
              </div>
            </div>

            <ScrollArea className="min-h-0 flex-1" contentProps={{ className: 'px-2 pb-2' }}>
              {isKbsLoading && bases.length === 0 ? (
                <div className="space-y-2 p-2">
                  <Skeleton className="h-14 w-full rounded-lg" />
                  <Skeleton className="h-14 w-full rounded-lg" />
                </div>
              ) : filteredBases.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-muted-foreground">
                  {bases.length === 0 ? t('atlas.sidebar.empty') : t('atlas.sidebar.no_matches')}
                </div>
              ) : (
                <div className="space-y-1">
                  {filteredBases.map((kb) => {
                    const isSelected = selectedBase?.id === kb.id
                    return (
                      <button
                        key={kb.id}
                        type="button"
                        onClick={() => onBaseIdChange(kb.id)}
                        className={cn(
                          'flex w-full flex-col gap-1.5 rounded-lg border px-3 py-2.5 text-left transition-colors',
                          isSelected
                            ? 'border-primary/40 bg-primary/8 text-foreground'
                            : 'border-transparent hover:bg-muted/60 text-foreground'
                        )}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-medium">{kb.name}</span>
                          {!kb.active ? (
                            <Badge variant="outline" className="text-[10px]">
                              {t('atlas.kb.inactive')}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span>{t('atlas.kb.counts', { sources: kb.source_count, chunks: kb.chunk_count })}</span>
                          {renderIndexingBadge(kb.indexing_state, kb.indexing_progress_pct, t)}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </ScrollArea>

            <div className="border-t border-border-subtle p-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full justify-center gap-1.5"
                onClick={() => void openWebUi()}>
                <OpenNewWindow className="size-3.5" aria-hidden />
                {t('atlas.actions.open_webui')}
              </Button>
            </div>
          </aside>

          <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {loadError ? (
              <FailureNotice className="mx-5 mt-4" error={loadError} source="atlas" retry={refreshAll} />
            ) : null}
            {selectedBase ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="truncate text-lg font-semibold text-foreground">{selectedBase.name}</h1>
                      {renderIndexingBadge(
                        indexingStatus && indexingStatus.active_jobs > 0 ? 'indexing' : selectedBase.indexing_state,
                        indexingStatus?.progress_pct ?? selectedBase.indexing_progress_pct,
                        t
                      )}
                      <Badge variant="outline" className="text-[11px]">
                        {t(`atlas.ocr.${selectedBase.ocr_mode}`)}
                      </Badge>
                    </div>
                    {selectedBase.description ? (
                      <p className="text-xs text-muted-foreground">{selectedBase.description}</p>
                    ) : null}
                    {indexingStatus && indexingStatus.active_jobs > 0 ? (
                      <div className="flex max-w-sm items-center gap-2 pt-1">
                        <Progress value={indexingStatus.progress_pct} className="h-1.5 flex-1" />
                        <span className="text-[11px] text-muted-foreground">
                          {Math.round(indexingStatus.progress_pct)}%
                        </span>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Button type="button" size="sm" onClick={() => setAgentsDialogOpen(true)}>
                      <Link className="size-3.5" aria-hidden />
                      {t('atlas.actions.connect_agent')}
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => void openWebUi(selectedBase.id)}>
                      <OpenNewWindow className="size-3.5" aria-hidden />
                      {t('atlas.actions.open_webui')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={t('atlas.actions.edit_kb')}
                      onClick={() => {
                        setEditingBase(selectedBase)
                        setKbDialogOpen(true)
                      }}>
                      <EditPencil className="size-3.5" aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={t('atlas.actions.delete_kb')}
                      onClick={() => setConfirmDeleteBase(selectedBase)}>
                      <Trash className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" disabled={mutating} onClick={() => void handlePickAndUploadFiles()}>
                      <Upload className="size-3.5" aria-hidden />
                      {t('atlas.actions.upload_files')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={mutating}
                      onClick={() => setUrlDialogOpen(true)}>
                      <Globe className="size-3.5" aria-hidden />
                      {t('atlas.actions.add_url')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={mutating}
                      onClick={() => {
                        setEditingNote(null)
                        setNoteDialogOpen(true)
                      }}>
                      <Notes className="size-3.5" aria-hidden />
                      {t('atlas.actions.add_note')}
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-44">
                      <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
                      <Input
                        value={sourceSearch}
                        onChange={(e) => setSourceSearch(e.target.value)}
                        placeholder={t('atlas.sources.search_placeholder')}
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                    <Select
                      value={sourceTypeFilter}
                      onValueChange={(v) => setSourceTypeFilter(v as AtlasSourceType | 'all')}>
                      <SelectTrigger className="h-8 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t('atlas.filters.all_types')}</SelectItem>
                        <SelectItem value="file">{t('atlas.filters.type_file')}</SelectItem>
                        <SelectItem value="url">{t('atlas.filters.type_url')}</SelectItem>
                        <SelectItem value="manual">{t('atlas.filters.type_manual')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={sourceStatusFilter}
                      onValueChange={(v) => setSourceStatusFilter(v as AtlasSourceStatus | 'all')}>
                      <SelectTrigger className="h-8 w-32 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t('atlas.filters.all_statuses')}</SelectItem>
                        <SelectItem value="ready">{t('atlas.source_status.ready')}</SelectItem>
                        <SelectItem value="processing">{t('atlas.source_status.processing')}</SelectItem>
                        <SelectItem value="error">{t('atlas.source_status.error')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <ScrollArea className="min-h-0 flex-1" contentProps={{ className: 'px-5 py-3' }}>
                  {isSourcesLoading && sources.length === 0 ? (
                    <div className="space-y-2">
                      <Skeleton className="h-12 w-full rounded-lg" />
                      <Skeleton className="h-12 w-full rounded-lg" />
                    </div>
                  ) : sources.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <p className="text-sm font-medium text-foreground">{t('atlas.sources.empty_title')}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{t('atlas.sources.empty_description')}</p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {sources.map((src) => (
                        <div
                          key={src.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-card/60 px-3.5 py-2.5">
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            {renderSourceIcon(src.type)}
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-medium text-foreground">{src.uri}</div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span>{t('atlas.sources.chunks', { count: src.chunk_count })}</span>
                              </div>
                              {src.error_message ? <SourceFailure message={src.error_message} /> : null}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {renderSourceStatusBadge(src.status, t)}
                            {src.type === 'manual' ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t('atlas.actions.edit_note')}
                                onClick={() => void handleEditManualSource(src)}>
                                <EditPencil className="size-3.5" aria-hidden />
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t('atlas.actions.reindex')}
                              disabled={mutating}
                              onClick={() => void reindexSource(selectedBase.id, src.id)}>
                              <Refresh className="size-3.5" aria-hidden />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t('atlas.actions.delete_source')}
                              disabled={mutating}
                              onClick={() => setConfirmDeleteSource(src)}>
                              <Trash className="size-3.5" aria-hidden />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6">
                <div className="max-w-sm space-y-3 text-center">
                  <Database className="mx-auto size-8 text-muted-foreground" aria-hidden />
                  <div className="space-y-1">
                    <h2 className="text-base font-medium text-foreground">{t('atlas.empty_kb.title')}</h2>
                    <p className="text-xs text-muted-foreground">{t('atlas.empty_kb.description')}</p>
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setEditingBase(null)
                        setKbDialogOpen(true)
                      }}>
                      <Plus className="size-3.5" aria-hidden />
                      {t('atlas.actions.create_kb')}
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => void openWebUi()}>
                      <OpenNewWindow className="size-3.5" aria-hidden />
                      {t('atlas.actions.open_webui')}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      )}

      <AtlasKbDialog
        open={kbDialogOpen}
        editingBase={editingBase}
        defaultOcrMode={status.limits?.default_ocr_mode}
        submitting={mutating}
        onOpenChange={setKbDialogOpen}
        onSubmit={async (values) => {
          if (editingBase) {
            await updateBase(editingBase.id, values)
          } else {
            const created = await createBase(values)
            onBaseIdChange(created.id)
          }
        }}
      />

      {selectedBase ? (
        <>
          <AtlasAgentsDialog open={agentsDialogOpen} base={selectedBase} onOpenChange={setAgentsDialogOpen} />
          <AtlasUrlDialog
            open={urlDialogOpen}
            submitting={mutating}
            onOpenChange={setUrlDialogOpen}
            onSubmit={(values) => addUrl(selectedBase.id, values)}
          />
          <AtlasNoteDialog
            open={noteDialogOpen}
            editingNote={editingNote}
            submitting={mutating}
            onOpenChange={setNoteDialogOpen}
            onSubmit={async (values) => {
              if (editingNote) {
                await updateText(selectedBase.id, editingNote.sourceId, values)
              } else {
                await addText(selectedBase.id, values.title, values.text)
              }
            }}
          />
        </>
      ) : null}

      <ConfirmDialog
        open={Boolean(confirmDeleteBase)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteBase(null)
        }}
        title={t('atlas.confirm.delete_kb_title')}
        description={t('atlas.confirm.delete_kb_description', { name: confirmDeleteBase?.name ?? '' })}
        confirmText={t('common.delete')}
        cancelText={t('common.cancel')}
        destructive
        onConfirm={async () => {
          if (!confirmDeleteBase) return
          const targetId = confirmDeleteBase.id
          setConfirmDeleteBase(null)
          await deleteBase(targetId)
          if (baseId === targetId) {
            onBaseIdChange(undefined)
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteSource)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteSource(null)
        }}
        title={t('atlas.confirm.delete_source_title')}
        description={t('atlas.confirm.delete_source_description', { name: confirmDeleteSource?.uri ?? '' })}
        confirmText={t('common.delete')}
        cancelText={t('common.cancel')}
        destructive
        onConfirm={async () => {
          if (!confirmDeleteSource || !selectedBase) return
          const srcId = confirmDeleteSource.id
          setConfirmDeleteSource(null)
          await deleteSource(selectedBase.id, srcId)
        }}
      />
    </>
  )
}
