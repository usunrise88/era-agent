import type { UpdateInfo } from 'builder-util-runtime'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { loggerService } from '@logger'
import { useAppUpdateState } from '@renderer/hooks/useAppUpdateState'
import { ipcApi, useIpcOn } from '@renderer/ipc'
import { popup } from '@renderer/services/popup'
import { toast } from '@renderer/services/toast'
import type { CacheAppUpdateState } from '@shared/data/cache/cacheValueTypes'
import { getActiveBrand } from '@shared/utils/brand'

const logger = loggerService.withContext('useAppUpdateHandler')

// Canonical manual download offered when the managed feed withholds the
// install's version. Mirrors the Releases link on the About settings page.
const RELEASES_URL = getActiveBrand().releasesUrl
const isEra = getActiveBrand().id === 'era'

/** Map updater failures to i18n keys. Never surface the raw HTTP body. */
export function getManualUpdateErrorMessageKey(
  error: { message?: string } | null | undefined
): NonNullable<CacheAppUpdateState['lastErrorKey']> {
  const message = error?.message ?? ''
  if (isUnpublishedReleaseError(message)) {
    return 'settings.about.updateNotPublished'
  }
  return 'settings.about.updateError'
}

function isUnpublishedReleaseError(message: string): boolean {
  const lower = message.toLowerCase()
  return (
    lower.includes('not_published') || (/\b503\b/.test(message) && /latest\.yml|httperror|http error/i.test(message))
  )
}

// Main-only IPC->notification subscriber (twin of useStorageMonitorNotification):
// maps updater IPC events onto toasts, notifications, and the update dialog.
//
// Intentionally a React hook, not a service: service-ification was considered and
// rejected — it depends on React-visible state (useAppUpdateState cache, toast/popup)
// and manages its own effect cleanup, and the renderer has no service lifecycle
// container, so a service would only add manual start/stop wiring for no gain.
export function useAppUpdateHandler() {
  const { t } = useTranslation()
  const { appUpdateState, updateAppUpdateState } = useAppUpdateState()
  const manualCheckRef = useRef(appUpdateState.manualCheck)
  const stateRef = useRef(appUpdateState)

  // Keep ref in sync with current state
  useEffect(() => {
    manualCheckRef.current = appUpdateState.manualCheck
  }, [appUpdateState.manualCheck])
  useEffect(() => {
    stateRef.current = appUpdateState
  }, [appUpdateState])

  // Dynamic import (S6c): the dialog drags the streamdown/remark markdown stack
  // (~0.84 MB) along — imperative, rarely shown, so it must not sit in main's first paint.
  const showUpdateDialog = (releaseInfo: UpdateInfo) => {
    import('@renderer/components/UpdateDialogPopup')
      .then(({ default: UpdateDialogPopup }) => UpdateDialogPopup.show({ releaseInfo }))
      .catch((error) => {
        // Update state stays — AboutSettings' static entry still opens the dialog.
        logger.error('Failed to load UpdateDialogPopup chunk:', error as Error)
      })
  }

  useIpcOn('app.updater.not_available', (payload) => {
    updateAppUpdateState({
      checking: false,
      manualCheck: false,
      lastErrorKey: null,
      // A withheld feed must not read as a successful "up to date" check.
      ...((payload?.isCurrent ?? true) && { checkedAt: Date.now() })
    })
    // Only surface the result for a user-initiated check.
    if (!manualCheckRef.current) return
    // A withheld feed (withdrawn, staged, or stale target) is not "up to date":
    // explain and offer the canonical manual download instead of the latest-version toast.
    if (!(payload?.isCurrent ?? true)) {
      void popup
        .confirm({
          title: t('settings.about.updateError'),
          content: t('settings.about.updateNotPublished'),
          okText: t('settings.about.releases.button'),
          cancelText: t('common.cancel'),
          icon: null
        })
        .then((openReleases) => {
          if (openReleases) {
            void ipcApi.request('system.shell.open_website', RELEASES_URL).catch((error: unknown) => {
              logger.error('Failed to open releases page', error as Error)
            })
          }
        })
      return
    }
    toast.success(t('settings.about.updateNotAvailable'))
  })

  useIpcOn('app.updater.available', ({ downloadsAutomatically = true, ...releaseInfo }) => {
    const current = stateRef.current
    const replaced = isEra && !!current.info && current.info.version !== releaseInfo.version
    const underway = current.info?.version === releaseInfo.version && (current.downloading || current.downloaded)
    updateAppUpdateState({
      checking: false,
      info: releaseInfo,
      available: true,
      lastErrorKey: null,
      ...(downloadsAutomatically && { downloading: true }),
      ...(replaced && { downloaded: false, downloadProgress: 0 }),
      // Portable: the offer waits for the user, unless this version is already on its way.
      ...(!downloadsAutomatically && !underway && { downloading: false, downloaded: false, downloadProgress: 0 })
    })
    if (!downloadsAutomatically && manualCheckRef.current) {
      updateAppUpdateState({ manualCheck: false })
      showUpdateDialog(releaseInfo)
    }
  })

  useIpcOn('app.updater.download_progress', (progress) => {
    updateAppUpdateState({
      // Era keeps "downloading" until the file is verified and `downloaded` arrives.
      downloading: isEra || progress.percent < 100,
      downloadProgress: progress.percent,
      downloadedBytes: progress.transferred,
      totalBytes: progress.total
    })
  })

  useIpcOn('app.updater.downloaded', (releaseInfo) => {
    updateAppUpdateState({
      downloading: false,
      info: releaseInfo,
      downloaded: true,
      lastErrorKey: null
    })
    // Auto show update dialog when download completes (only if user manually triggered the check).
    if (manualCheckRef.current) showUpdateDialog(releaseInfo)
  })

  useIpcOn('app.updater.error', (error) => {
    updateAppUpdateState({
      checking: false,
      downloading: false,
      downloadProgress: 0,
      manualCheck: false,
      lastErrorKey: getManualUpdateErrorMessageKey(error)
    })
    // AppUpdaterService swallows updater failures after broadcasting UpdateError, so
    // AboutSettings.onCheckUpdate never sees them — surface it here for manual checks.
    if (manualCheckRef.current) {
      void popup.info({
        title: t('settings.about.updateError'),
        content: t(getManualUpdateErrorMessageKey(error)),
        icon: null
      })
    }
  })
}
