import { BookOpen, FileText, LoaderCircle, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'

import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@cherrystudio/ui'
import { useCache } from '@data/hooks/useCache'
import { TONE_CLASSES } from '@renderer/components/chat/messages/tools/mcp/dialogist/DialogistResultCard'
import { failureDetails } from '@renderer/components/failure/failureActions'
import { FailureLine } from '@renderer/components/failure/FailureLine'
import { FailureNotice } from '@renderer/components/failure/FailureNotice'
import { useDialogistAuthState } from '@renderer/enterprise/dialogist/useDialogistAuth'
import { ipcApi } from '@renderer/ipc'
import { formatFileSize } from '@renderer/utils/file'
import type { ComposerAttachment } from '@renderer/utils/message/composerAttachment'
import { cn } from '@renderer/utils/style'
import type { CacheKnowledgeUpload } from '@shared/data/cache/cacheValueTypes'
import type { AtlasClientLimits } from '@shared/ipc/schemas/atlas'
import { getActiveBrand } from '@shared/utils/brand'
import { classifyFailure } from '@shared/utils/failure'
import { createFilePathHandle } from '@shared/utils/file'

import {
  addFilesToKnowledgeBase,
  atlasFormats,
  dismissUpload,
  readUploadProgress,
  rejectAtlasFile,
  updateUpload,
  uploadCacheKey,
  indexingFailureKind
} from './knowledgeUpload'

const INDEXING_POLL_INTERVAL_MS = 2500

type PathAttachment = ComposerAttachment & { path: NonNullable<ComposerAttachment['path']> }

const CardClass = 'mx-2 mb-1.5 rounded-xl border border-border bg-card text-card-foreground'
const IconTileClass = 'grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-foreground'

const STATE_KEYS: Record<CacheKnowledgeUpload['state'], string> = {
  uploading: 'atlas.chat_upload.state.uploading',
  indexing: 'atlas.chat_upload.state.indexing',
  ready: 'atlas.chat_upload.state.ready',
  error: 'atlas.chat_upload.state.error'
}

const STATE_TONES: Record<CacheKnowledgeUpload['state'], keyof typeof TONE_CLASSES> = {
  uploading: 'idle',
  indexing: 'idle',
  ready: 'ok',
  error: 'error'
}

/** What the base accepts, said before anything is sent. */
function Limits({ limits }: { limits: AtlasClientLimits | null | undefined }) {
  const { t } = useTranslation()
  if (!limits) return null
  return (
    <p className="m-0 text-muted-foreground text-xs">
      {t('atlas.chat_upload.limits', {
        formats: atlasFormats(limits).join(', '),
        maxMb: limits.max_file_size_mb
      })}
    </p>
  )
}

function AddDialog({
  files,
  limits,
  orgKey,
  onClose,
  onSubmit
}: {
  files: PathAttachment[]
  limits: AtlasClientLimits | null | undefined
  orgKey: string
  onClose: () => void
  onSubmit: (base: { id: string; name: string }, files: PathAttachment[]) => void
}) {
  const { t } = useTranslation()
  const [pickedBaseId, setPickedBaseId] = useState<string>()
  const [excluded, setExcluded] = useState<readonly string[]>([])
  const { data: page, error } = useSWR(['atlas/chat-bases', orgKey], () =>
    ipcApi.request('atlas.kb.list', { active: true, limit: 100, offset: 0 })
  )
  // A file attached by path (an @-mention) carries no size yet.
  const unsized = files.filter((file) => !file.size).map((file) => file.path)
  const { data: sizes } = useSWR(unsized.length ? ['atlas/chat-file-sizes', ...unsized] : null, async () =>
    Object.fromEntries(
      await Promise.all(
        unsized.map(async (path) => {
          const metadata = await ipcApi.request('file.get_metadata', createFilePathHandle(path))
          return [path, metadata?.size ?? 0] as const
        })
      )
    )
  )

  const bases = page?.items ?? []
  const base = bases.find((item) => item.id === pickedBaseId) ?? bases[0]
  const rows = files.map((file) => {
    const size = file.size || sizes?.[file.path] || 0
    const rejection = rejectAtlasFile({ name: file.path, size }, limits)
    return { file, size, rejection, selected: !rejection && !excluded.includes(file.fileTokenSourceId) }
  })
  const accepted = rows.filter((row) => row.selected).map((row) => row.file)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t('atlas.chat_upload.dialog_title')}</DialogTitle>
          <DialogDescription>{t('atlas.chat_upload.dialog_description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {error ? (
            <FailureNotice error={error} source="atlas" />
          ) : page && !bases.length ? (
            <p className="m-0 text-muted-foreground text-sm">{t('atlas.chat_upload.no_bases')}</p>
          ) : (
            <div className="space-y-1.5">
              <Label>{t('atlas.chat_upload.base_label')}</Label>
              <Select value={base?.id ?? ''} onValueChange={setPickedBaseId} disabled={!base}>
                <SelectTrigger aria-label={t('atlas.chat_upload.base_label')} className="w-full">
                  <SelectValue placeholder={t('common.loading')} />
                </SelectTrigger>
                <SelectContent>
                  {bases.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <Limits limits={limits} />

          <ul className="m-0 max-h-60 list-none overflow-y-auto rounded-xl border border-border p-0">
            {rows.map(({ file, size, rejection, selected }) => (
              <li key={file.fileTokenSourceId} className="border-border-subtle border-t first:border-t-0">
                <label className="flex cursor-pointer items-center gap-2.5 px-3.5 py-2 has-[:disabled]:cursor-default">
                  <Checkbox
                    aria-label={file.origin_name}
                    checked={selected}
                    disabled={!!rejection}
                    onCheckedChange={(checked) =>
                      setExcluded((current) =>
                        checked === true
                          ? current.filter((id) => id !== file.fileTokenSourceId)
                          : [...current, file.fileTokenSourceId]
                      )
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm" title={file.origin_name}>
                      {file.origin_name}
                    </span>
                    <span className={cn('block text-xs', rejection ? 'text-destructive' : 'text-muted-foreground')}>
                      {rejection === 'unsupported'
                        ? t('atlas.chat_upload.unsupported')
                        : rejection === 'too_large'
                          ? t('atlas.chat_upload.too_large', { maxMb: limits?.max_file_size_mb })
                          : size
                            ? formatFileSize(size)
                            : null}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!base || !accepted.length || (!!unsized.length && !sizes)}
            onClick={() => base && onSubmit(base, accepted)}>
            {t('common.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Asks one base about everything it is still indexing for this session. */
function IndexingWatch({
  sessionId,
  baseId,
  uploads
}: {
  sessionId: string
  baseId: string
  uploads: CacheKnowledgeUpload[]
}) {
  const { t } = useTranslation()
  // Keyed by what is tracked, so an answer fetched before a file was accepted is never read for it.
  const tracked = uploads.flatMap((upload) => upload.sourceIds ?? []).join()
  const { data, error } = useSWR(
    ['atlas/chat-sources', baseId, tracked],
    () => ipcApi.request('atlas.sources.list', { kbId: baseId, limit: 500, offset: 0 }),
    { refreshInterval: INDEXING_POLL_INTERVAL_MS, errorRetryInterval: 5000, revalidateOnFocus: false }
  )

  useEffect(() => {
    if (!data) return
    for (const upload of uploads) {
      const progress = readUploadProgress(upload.sourceIds ?? [], data.items)
      if (progress.state !== 'indexing') updateUpload(sessionId, upload.id, progress)
    }
  }, [data, sessionId, uploads])

  if (!error) return null
  const kind = classifyFailure(error, 'atlas')
  return (
    <FailureLine
      className="border-border-subtle border-t px-3 py-1.5"
      title={t('atlas.chat_upload.status_unknown', { error: t(`failure.${kind}.title`) })}
      details={failureDetails(error)}
    />
  )
}

function UploadFailure({ upload }: { upload: CacheKnowledgeUpload }) {
  const { t } = useTranslation()
  if (!upload.error) return <FailureLine title={t('atlas.chat_upload.not_finished')} />
  const kind = upload.failure ?? indexingFailureKind(upload.error)
  // With sources accepted the file reached Atlas, so what failed is the indexing.
  const fallback = upload.sourceIds ? 'atlas.error.indexing_failed' : 'atlas.error.upload_failed'
  return (
    <FailureLine
      title={t(kind === 'unknown' ? fallback : `failure.${kind}.title`)}
      hint={t(kind === 'unknown' ? 'atlas.error.indexing_hint' : `failure.${kind}.hint`)}
      details={upload.error}
    />
  )
}

function Progress({ sessionId, uploads }: { sessionId: string; uploads: CacheKnowledgeUpload[] }) {
  const { t } = useTranslation()
  const indexing = useMemo(() => {
    const byBase = new Map<string, CacheKnowledgeUpload[]>()
    for (const upload of uploads) {
      if (upload.state === 'indexing') byBase.set(upload.baseId, [...(byBase.get(upload.baseId) ?? []), upload])
    }
    return [...byBase]
  }, [uploads])

  return (
    <section aria-label={t('atlas.chat_upload.progress_title')} className={cn(CardClass, 'overflow-hidden')}>
      <ul className="m-0 max-h-40 list-none overflow-y-auto p-0">
        {uploads.map((upload) => {
          const busy = upload.state === 'uploading' || upload.state === 'indexing'
          return (
            <li
              key={upload.id}
              data-state={upload.state}
              className="flex min-w-0 items-center gap-2.5 border-border-subtle border-t px-3 py-1.5 first:border-t-0">
              <span className={IconTileClass}>
                <FileText aria-hidden className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-[13px] leading-5" title={upload.fileName}>
                  {upload.fileName}
                </div>
                <div className="break-words text-muted-foreground text-xs">{upload.baseName}</div>
                {upload.state === 'error' && <UploadFailure upload={upload} />}
              </div>
              <Badge className={cn('shrink-0 gap-1 border-transparent', TONE_CLASSES[STATE_TONES[upload.state]])}>
                {busy && <LoaderCircle aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />}
                {t(STATE_KEYS[upload.state])}
              </Badge>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                // A file on its way cannot be called back.
                className={cn(busy && 'invisible')}
                aria-label={t('atlas.chat_upload.dismiss', { name: upload.fileName })}
                onClick={() => dismissUpload(sessionId, upload.id)}>
                <X aria-hidden className="size-3.5" />
              </Button>
            </li>
          )
        })}
      </ul>
      {indexing.map(([baseId, tracked]) => (
        <IndexingWatch key={baseId} sessionId={sessionId} baseId={baseId} uploads={tracked} />
      ))}
    </section>
  )
}

function AtlasUpload({ sessionId, files }: { sessionId: string; files: readonly ComposerAttachment[] }) {
  const { t } = useTranslation()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [uploads] = useCache(uploadCacheKey(sessionId))
  const candidates = files.filter((file): file is PathAttachment => !!file.path)

  const { data: auth } = useDialogistAuthState(true)
  const orgKey = `${auth?.activeOrgId ?? ''}::${auth?.provisioning?.atlas.base_url ?? ''}`
  const { data: status } = useSWR(
    candidates.length && auth?.phase === 'signed-in' ? ['atlas/chat-status', orgKey] : null,
    () => ipcApi.request('atlas.status')
  )
  const offered = candidates.length > 0 && !!status?.enabled

  return (
    <>
      {uploads.length > 0 && <Progress sessionId={sessionId} uploads={uploads} />}
      {offered && (
        <div
          data-ui="chat.composer.knowledge-upload"
          className={cn(CardClass, 'flex items-center gap-2.5 px-3 py-1.5')}>
          <span className={IconTileClass}>
            <BookOpen aria-hidden className="size-4" />
          </span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">{t('atlas.chat_upload.offer')}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => setDialogOpen(true)}>
            {t('atlas.chat_upload.add')}
          </Button>
        </div>
      )}
      {dialogOpen && offered && (
        <AddDialog
          files={candidates}
          limits={status.limits}
          orgKey={orgKey}
          onClose={() => setDialogOpen(false)}
          onSubmit={(base, accepted) => {
            setDialogOpen(false)
            void addFilesToKnowledgeBase(
              sessionId,
              base,
              accepted.map((file) => ({ path: file.path, name: file.origin_name }))
            )
          }}
        />
      )}
    </>
  )
}

/**
 * Files attached in the composer stay attached to the message; this also offers to add them to an
 * Atlas knowledge base, and shows how that is going.
 */
export function ChatKnowledgeUpload(props: { sessionId: string; files: readonly ComposerAttachment[] }) {
  return getActiveBrand().features.atlasKnowledge ? <AtlasUpload {...props} /> : null
}
