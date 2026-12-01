import type { UpdateInfo } from 'builder-util-runtime'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { lt, valid } from 'semver'

import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Progress,
  ScrollArea
} from '@cherrystudio/ui'
import { loggerService } from '@logger'
import { getBrandAssets } from '@renderer/components/brand/brandAssets'
import { ReleaseNotes } from '@renderer/components/ReleaseNotes'
import { UpgradeReleaseNotes } from '@renderer/components/UpgradeReleaseNotes'
import { useAppUpdateState } from '@renderer/hooks/useAppUpdateState'
import { useEraReleaseChoices } from '@renderer/hooks/useEraReleaseChoices'
import { ipcApi } from '@renderer/ipc'
import {
  CLEARED_UPDATE_STATE,
  ERA_PRIMARY_BUTTON_CLASS,
  ERA_SOLID_SURFACE_CLASS,
  formatMegabytes
} from '@renderer/utils/eraUpdate'
import { cn } from '@renderer/utils/style'
import { appUpdateErrorCodes } from '@shared/ipc/errors/appUpdate'
import { IpcError } from '@shared/ipc/errors/IpcError'
import { getActiveBrand } from '@shared/utils/brand'
import { stripReleaseNotesHeading } from '@shared/utils/releaseNotes'

const logger = loggerService.withContext('EraUpdateDialog')

// The first version with a data folder of its own; '-0' keeps its pre-releases on this side.
const OWN_DATA_FOLDER_SINCE = '0.4.2-0'

type DownloadErrorKey =
  | 'update.era.errors.checksum'
  | 'update.era.errors.not_writable'
  | 'update.era.errors.unavailable'
  | 'update.era.errors.download'
  | 'update.era.errors.restart'

function getDownloadErrorKey(error: unknown): DownloadErrorKey | null {
  const code = error instanceof IpcError ? error.code : undefined
  if (code === appUpdateErrorCodes.CANCELLED) return null
  if (code === appUpdateErrorCodes.CHECKSUM_MISMATCH) return 'update.era.errors.checksum'
  if (code === appUpdateErrorCodes.NOT_WRITABLE) return 'update.era.errors.not_writable'
  if (code === appUpdateErrorCodes.UNAVAILABLE) return 'update.era.errors.unavailable'
  return 'update.era.errors.download'
}

interface EraUpdateDialogProps {
  version: string
  /** The offer from the update check; absent for a version picked from the release list. */
  releaseInfo: UpdateInfo | null
  open: boolean
  onClose: () => void
}

/** Era's update window: what changes, the download, and the restart that applies it. */
export function EraUpdateDialog({ version, releaseInfo, open, onClose }: EraUpdateDialogProps) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? i18n.language
  const { appUpdateState, updateAppUpdateState } = useAppUpdateState()
  const { choices, failed } = useEraReleaseChoices()
  const [pending, setPending] = useState(false)
  const [ready, setReady] = useState(false)
  const [tasksRunning, setTasksRunning] = useState(false)
  const [errorKey, setErrorKey] = useState<DownloadErrorKey | null>(null)
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  }, [open])

  const brand = getActiveBrand()
  const release = choices?.releases.find((candidate) => candidate.version === version)
  const currentVersion = choices?.currentVersion ?? __APP_RELEASE_VERSION__
  const isDowngrade = !!valid(version) && !!valid(currentVersion) && lt(version, currentVersion)
  const leavesOwnData = isDowngrade && !!choices?.ownDataFolder && lt(version, OWN_DATA_FOLDER_SINCE)
  const portableDirectory = choices?.portableDirectory ?? null
  const portable = portableDirectory !== null
  const sizeBytes = release?.sizeBytes || releaseInfo?.files?.[0]?.size || 0
  const size = sizeBytes ? formatMegabytes(sizeBytes, language) : ''
  const offeredNotes =
    typeof releaseInfo?.releaseNotes === 'string' ? stripReleaseNotesHeading(releaseInfo.releaseNotes) : ''

  const isThisVersion = appUpdateState.info?.version === version
  const downloaded = ready || (isThisVersion && appUpdateState.downloaded)
  const downloading = !downloaded && (pending || (isThisVersion && appUpdateState.downloading))
  const percent = isThisVersion ? appUpdateState.downloadProgress : 0
  const blocked = !downloaded && !downloading && release?.installable === false

  const openReleasePage = () => {
    void ipcApi
      .request('system.shell.open_website', release?.pageUrl ?? brand.releasesUrl)
      .catch((error: unknown) => logger.error('Failed to open the release page', error as Error))
  }

  const close = () => {
    updateAppUpdateState({ manualCheck: false, dismissedVersion: version })
    onClose()
  }

  const restart = async () => {
    setErrorKey(null)
    try {
      await ipcApi.request('app.updater.quit_and_install')
      onClose()
    } catch (error) {
      logger.error('Failed to restart into the update', error as Error)
      setErrorKey('update.era.errors.restart')
    }
  }

  const download = async () => {
    setErrorKey(null)
    setPending(true)
    try {
      const result = await ipcApi.request('app.updater.release.download', { version })
      setReady(true)
      // The portable button promises a restart; closing the window or running tasks withdraw it.
      if (portable && !isDowngrade && openRef.current) {
        if (result.tasksRunning) setTasksRunning(true)
        else await restart()
      }
    } catch (error) {
      logger.warn('Failed to download the release', { version, error })
      setErrorKey(getDownloadErrorKey(error))
    } finally {
      setPending(false)
    }
  }

  const cancelDownload = async () => {
    try {
      await ipcApi.request('app.updater.download.cancel')
      updateAppUpdateState(isDowngrade ? CLEARED_UPDATE_STATE : { downloading: false, downloadProgress: 0 })
    } catch (error) {
      logger.error('Failed to cancel the download', error as Error)
    }
  }

  const primaryLabel = downloaded
    ? t('update.era.dialog.restart')
    : downloading
      ? t('update.era.dialog.downloading')
      : isDowngrade
        ? t('update.era.dialog.download_version', { version })
        : portable
          ? t('update.era.dialog.download_restart')
          : t('update.era.dialog.download_install')

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && close()}>
      <DialogContent
        className={cn('flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-[560px]', ERA_SOLID_SURFACE_CLASS)}>
        <DialogHeader className="flex-row items-center gap-3 pr-8 text-left">
          <img src={getBrandAssets().appIcon} alt="" className="size-11 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <DialogTitle>
              {isDowngrade ? t('update.era.rollback.title', { version }) : `${brand.productName} ${version}`}
            </DialogTitle>
            <p className="mt-1 text-muted-foreground text-xs">
              {[
                t(portable ? 'update.era.dialog.current_portable' : 'update.era.dialog.current', {
                  version: currentVersion
                }),
                size
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <Badge className={release?.prerelease ? 'bg-warning-subtle text-warning-subtle-foreground' : 'bg-muted'}>
            {release?.prerelease
              ? t('update.era.dialog.prerelease')
              : portable
                ? t('update.era.dialog.portable')
                : t('update.era.dialog.stable')}
          </Badge>
        </DialogHeader>

        <div className="flex min-h-0 flex-col gap-3 text-sm">
          {isDowngrade ? (
            <>
              <Alert
                type="warning"
                message={
                  leavesOwnData
                    ? t('update.era.rollback.own_data_warning')
                    : t('update.era.rollback.warning', { version: currentVersion })
                }
              />
              {size && (
                <p className="m-0 text-muted-foreground">
                  {t(portable ? 'update.era.rollback.size_portable' : 'update.era.rollback.size', { size })}
                </p>
              )}
            </>
          ) : (
            <>
              <h4 className="m-0 font-medium text-muted-foreground text-xs">{t('update.era.dialog.changes')}</h4>
              <ScrollArea viewportProps={{ className: 'overflow-x-hidden' }} className="min-h-0 max-h-56">
                {releaseInfo ? (
                  <UpgradeReleaseNotes releaseInfo={{ ...releaseInfo, releaseNotes: offeredNotes }} />
                ) : (
                  <ReleaseNotes content={release?.notes || t('update.noReleaseNotes')} />
                )}
              </ScrollArea>
            </>
          )}

          {portable && !downloaded && release?.installable && (
            <div className="rounded-lg bg-muted px-3 py-2.5 text-muted-foreground text-xs leading-5">
              {!isDowngrade && <p className="m-0 mb-1.5 text-foreground">{t('update.era.portable.explanation')}</p>}
              <p className="m-0 break-all">
                {t('update.era.portable.folder')} <code className="text-foreground">{portableDirectory}</code>
              </p>
              <p className="m-0 break-all">{t('update.era.portable.file', { file: release.fileName })}</p>
              <p className="m-0">{t('update.era.portable.data')}</p>
            </div>
          )}

          {downloading && (
            <div className="space-y-1.5">
              <Progress value={percent} aria-label={t('update.era.dialog.downloading')} />
              <p role="status" className="m-0 text-muted-foreground text-xs tabular-nums">
                {isThisVersion && appUpdateState.totalBytes
                  ? t('update.era.dialog.progress', {
                      done: formatMegabytes(appUpdateState.downloadedBytes ?? 0, language),
                      total: formatMegabytes(appUpdateState.totalBytes, language)
                    })
                  : t('update.era.dialog.downloading')}
              </p>
            </div>
          )}

          {downloaded && (
            <p role="status" className="m-0 text-muted-foreground">
              {tasksRunning ? t('update.era.dialog.tasks_running') : t('update.era.dialog.ready')}
            </p>
          )}
          {blocked && <p className="m-0 text-muted-foreground">{t('update.era.errors.unavailable')}</p>}
          {failed && !releaseInfo && <p className="m-0 text-muted-foreground">{t('settings.about.versions.error')}</p>}
          {errorKey && <Alert type="error" message={t(errorKey)} />}
        </div>

        <DialogFooter className="flex-wrap items-center gap-2">
          {downloading ? (
            <Button variant="ghost" className="mr-auto" onClick={() => void cancelDownload()}>
              {t('update.era.dialog.cancel_download')}
            </Button>
          ) : (
            (portable || blocked || errorKey) && (
              <Button variant="ghost" className="mr-auto text-primary" onClick={openReleasePage}>
                {t('update.era.dialog.open_release')}
              </Button>
            )
          )}
          <Button variant="outline" onClick={close}>
            {isDowngrade && !downloading && !downloaded ? t('common.cancel') : t('update.later')}
          </Button>
          {!blocked && (
            <Button
              className={ERA_PRIMARY_BUTTON_CLASS}
              disabled={downloading}
              onClick={() => void (downloaded ? restart() : download())}>
              {primaryLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
