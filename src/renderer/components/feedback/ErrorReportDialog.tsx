import { ArrowLeft, Check } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SegmentedControl,
  Textarea
} from '@cherrystudio/ui'
import { loggerService } from '@logger'
import { getBrandAssets } from '@renderer/components/brand/brandAssets'
import { ipcApi } from '@renderer/ipc'
import { ERA_PRIMARY_BUTTON_CLASS, ERA_SOLID_SURFACE_CLASS } from '@renderer/utils/eraUpdate'
import { formatFileSize } from '@renderer/utils/file'
import { cn } from '@renderer/utils/style'
import { diagnosticsErrorCodes } from '@shared/ipc/errors/diagnostics'
import { IpcError } from '@shared/ipc/errors/IpcError'
import type { DiagnosticRange } from '@shared/ipc/schemas/diagnostics'
import type { OutputFor } from '@shared/ipc/types'
import { getActiveBrand } from '@shared/utils/brand'
import { DIAGNOSTIC_DESCRIPTION_MAX_BYTES, diagnosticDescriptionByteLength } from '@shared/utils/diagnostics'
import { classifyFailure } from '@shared/utils/failure'
import { createFilePathHandle } from '@shared/utils/file'

const logger = loggerService.withContext('ErrorReportDialog')

type Inspection = OutputFor<'diagnostics.bundle.inspect'>
type SavedReport = Extract<OutputFor<'diagnostics.bundle.export'>, { status: 'saved' }>
type AppInfo = OutputFor<'app.get_info'>
type ReportErrorKey =
  | 'error_report.errors.busy'
  | 'error_report.errors.destination'
  | 'error_report.errors.disk_full'
  | 'error_report.errors.failed'

const RANGES = [
  { value: '24h', labelKey: 'settings.about.diagnostics.ranges.24h' },
  { value: '3d', labelKey: 'settings.about.diagnostics.ranges.3d' },
  { value: '7d', labelKey: 'settings.about.diagnostics.ranges.7d' }
] as const

function toErrorKey(error: unknown): ReportErrorKey {
  if (classifyFailure(error) === 'disk_full') return 'error_report.errors.disk_full'
  const code = error instanceof IpcError ? error.code : undefined
  return code === diagnosticsErrorCodes.DESTINATION_INSIDE_SOURCE ||
    code === diagnosticsErrorCodes.DESTINATION_IS_SOURCE
    ? 'error_report.errors.destination'
    : 'error_report.errors.failed'
}

interface ErrorReportDialogProps {
  open: boolean
  onClose: () => void
  /** Returns to the screen the report was opened from. */
  onBack?: () => void
  initialDescription?: string
  /** The conversation the error happened in; limits chat records to it. */
  chatTopicId?: string
}

/**
 * Era's error report: shows what the archive will hold, saves it where the user chooses, and leaves
 * handing it over to them. Nothing is sent. Works without app providers, for the crash screens.
 */
export function ErrorReportDialog({
  open,
  onClose,
  onBack,
  initialDescription = '',
  chatTopicId
}: ErrorReportDialogProps) {
  const { t } = useTranslation(undefined, { useSuspense: false })
  const brand = getActiveBrand()
  const descriptionId = useId()
  const chatsId = useId()
  const [description, setDescription] = useState(initialDescription)
  const [range, setRange] = useState<DiagnosticRange>('3d')
  const [includeChats, setIncludeChats] = useState(false)
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<SavedReport | null>(null)
  const [errorKey, setErrorKey] = useState<ReportErrorKey | 'error_report.errors.reveal' | null>(null)

  useEffect(() => {
    void ipcApi
      .request('app.get_info')
      .then(setAppInfo)
      .catch((error: unknown) => logger.warn('Failed to read the app version', { error }))
  }, [])

  useEffect(() => {
    let current = true
    setInspection(null)
    void ipcApi
      .request('diagnostics.bundle.inspect', { range })
      .then((result) => current && setInspection(result))
      // The sizes are a preview; the report can be collected without them.
      .catch((error: unknown) => logger.warn('Failed to measure the report sources', { error }))
    return () => {
      current = false
    }
  }, [range])

  const logs = inspection?.sources.logs
  const chatCount = inspection?.sources.chatRecords.messageCount
  const noChats = !chatTopicId && chatCount === 0
  const withChats = includeChats && !noChats
  const tooLong = diagnosticDescriptionByteLength(description.trim()) > DIAGNOSTIC_DESCRIPTION_MAX_BYTES

  const collect = async () => {
    setErrorKey(null)
    setSaving(true)
    try {
      const result = await ipcApi.request('diagnostics.bundle.export', {
        includeLogs: true,
        // Traces hold request and answer texts, so they follow the chat records choice.
        includeTraces: withChats,
        includeChatRecords: withChats,
        includeSettings: true,
        ...(withChats && chatTopicId ? { chatTopicId } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        range
      })
      if (result.status === 'saved') setSaved(result)
      else if (result.status === 'busy') setErrorKey('error_report.errors.busy')
    } catch (error) {
      logger.error('Failed to save the error report', error as Error)
      setErrorKey(toErrorKey(error))
    } finally {
      setSaving(false)
    }
  }

  const reveal = async () => {
    if (!saved) return
    setErrorKey(null)
    try {
      await ipcApi.request('file.show_in_folder', createFilePathHandle(saved.filePath))
    } catch (error) {
      logger.error('Failed to show the error report', error as Error)
      setErrorKey('error_report.errors.reveal')
    }
  }

  const contents = [
    t('error_report.contents.system'),
    !logs
      ? t('error_report.contents.logs')
      : logs.fileCount === 0
        ? t('error_report.contents.logs_none')
        : t('error_report.contents.logs_sized', {
            files: logs.fileCount,
            size: formatFileSize(logs.estimatedBytes)
          }),
    t('error_report.contents.settings'),
    ...(brand.features.dialogistAuth ? [t('error_report.contents.connection_check')] : []),
    t('error_report.contents.crash_dumps'),
    ...(description.trim() ? [t('error_report.contents.description')] : [])
  ]

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && !saving && onClose()}>
      <DialogContent
        showCloseButton={!saving}
        closeLabel={t('common.close')}
        closeOnOverlayClick={false}
        className={cn('flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-[560px]', ERA_SOLID_SURFACE_CLASS)}>
        <DialogHeader className="flex-row items-center gap-3 pr-8 text-left">
          {onBack && !saving && (
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('common.back')} onClick={onBack}>
              <ArrowLeft className="size-4" aria-hidden />
            </Button>
          )}
          <img src={getBrandAssets().appIcon} alt="" className="size-11 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <DialogTitle>{t('error_report.title')}</DialogTitle>
            <DialogDescription className="mt-1 text-muted-foreground text-xs">
              {appInfo ? `${brand.productName} ${appInfo.version}` : brand.productName}
            </DialogDescription>
          </div>
          {appInfo && (
            <Badge className="bg-muted">
              {appInfo.isPortable ? t('update.era.dialog.portable') : t('error_report.installer')}
            </Badge>
          )}
        </DialogHeader>

        {/* The negative margin keeps focus rings from being clipped by the scroll box. */}
        <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 text-sm">
          {saved ? (
            <>
              <div className="flex items-start gap-3 rounded-lg bg-muted px-3 py-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <div className="min-w-0">
                  <p role="status" className="m-0 font-medium">
                    {t('error_report.saved.title')}
                  </p>
                  <p className="m-0 break-all text-muted-foreground text-xs leading-5">
                    {saved.filePath} · {formatFileSize(saved.archiveBytes)}
                  </p>
                </div>
              </div>
              <p className="m-0">{t('error_report.saved.hand_over')}</p>
              {saved.hasWarnings && (
                <p className="m-0 text-muted-foreground text-xs">{t('error_report.saved.partial')}</p>
              )}
            </>
          ) : (
            <>
              <label htmlFor={descriptionId} className="font-medium text-muted-foreground text-xs">
                {t('error_report.description_label')}
              </label>
              <Textarea.Input
                id={descriptionId}
                value={description}
                onValueChange={setDescription}
                placeholder={t('error_report.description_placeholder')}
                className="min-h-20 shrink-0"
                disabled={saving}
                hasError={tooLong}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="m-0 font-medium text-muted-foreground text-xs">{t('error_report.contents.title')}</h4>
                <SegmentedControl<DiagnosticRange>
                  value={range}
                  onValueChange={setRange}
                  disabled={saving}
                  options={RANGES.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
                  size="sm"
                />
              </div>
              <div className="rounded-lg bg-muted px-3 py-2.5 text-xs leading-5">
                {/* The app's base styles remove list markers, so the bullets are drawn here. */}
                <ul className="m-0 p-0">
                  {contents.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span aria-hidden="true">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <p className="m-0 mt-2 text-muted-foreground">{t('error_report.redaction_note')}</p>
              </div>
              <label htmlFor={chatsId} className="flex cursor-pointer items-start gap-3">
                <Checkbox
                  id={chatsId}
                  checked={withChats}
                  disabled={saving || noChats}
                  onCheckedChange={(checked) => setIncludeChats(checked === true)}
                />
                <span>
                  {chatTopicId ? t('error_report.chats.label_topic') : t('error_report.chats.label')}
                  {!chatTopicId && chatCount !== undefined && (
                    <span className="block text-muted-foreground text-xs">
                      {t('error_report.chats.count', { messages: chatCount })}
                    </span>
                  )}
                </span>
              </label>
              {withChats && <Alert type="warning" message={t('error_report.chats.warning')} />}
            </>
          )}
          {errorKey && <Alert type="error" message={t(errorKey)} />}
        </div>

        <DialogFooter className="flex-wrap items-center gap-2">
          <Button variant="outline" disabled={saving} onClick={onClose}>
            {saved ? t('common.close') : t('common.cancel')}
          </Button>
          <Button
            className={ERA_PRIMARY_BUTTON_CLASS}
            loading={saving}
            disabled={saving || tooLong}
            onClick={() => void (saved ? reveal() : collect())}>
            {saved ? t('error_report.reveal') : saving ? t('error_report.collecting') : t('error_report.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
