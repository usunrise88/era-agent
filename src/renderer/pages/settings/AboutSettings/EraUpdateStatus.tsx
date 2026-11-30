import { useTranslation } from 'react-i18next'

import type { useAppUpdateState } from '@renderer/hooks/useAppUpdateState'
import { cn } from '@renderer/utils/style'
import { formatRelativeTime } from '@renderer/utils/time'

type AppUpdateState = ReturnType<typeof useAppUpdateState>['appUpdateState']

/** One line on where the app stands: checking, offered, downloading, ready or up to date. */
export function EraUpdateStatus({ state }: { state: AppUpdateState }) {
  const { t, i18n } = useTranslation()
  const version = state.info?.version

  let text: string | null = null
  let tone = 'text-muted-foreground'
  if (state.checking) {
    text = t('settings.about.era.status.checking')
  } else if (state.lastErrorKey) {
    text = t(state.lastErrorKey)
    tone = 'text-error'
  } else if (state.available && version) {
    text = state.downloaded
      ? t('settings.about.era.status.ready', { version })
      : state.downloading
        ? t('settings.about.era.status.downloading', { version, percent: Math.floor(state.downloadProgress) })
        : t('settings.about.era.status.available', { version })
  } else if (state.checkedAt) {
    const when =
      Date.now() - state.checkedAt < 60_000
        ? t('settings.about.era.status.just_now')
        : formatRelativeTime(new Date(state.checkedAt).toISOString(), i18n.resolvedLanguage ?? i18n.language)
    text = t('settings.about.era.status.latest', { when })
    tone = 'text-success'
  }

  if (!text) return null
  return (
    <p role="status" className={cn('m-0 mt-1.5 text-xs', tone)}>
      {text}
    </p>
  )
}
