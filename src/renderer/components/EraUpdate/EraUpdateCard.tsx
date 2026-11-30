import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { gt, valid } from 'semver'

import { Button } from '@cherrystudio/ui'
import { loggerService } from '@logger'
import { getBrandAssets } from '@renderer/components/brand/brandAssets'
import { useAppUpdateState } from '@renderer/hooks/useAppUpdateState'
import { ERA_PRIMARY_BUTTON_CLASS, ERA_SOLID_SURFACE_CLASS } from '@renderer/utils/eraUpdate'
import { cn } from '@renderer/utils/style'
import { summarizeReleaseNotes } from '@shared/utils/releaseNotes'

const logger = loggerService.withContext('EraUpdateCard')

/** The corner notification for a newer version. Dismissed per version until the next start. */
export function EraUpdateCard() {
  const { t } = useTranslation()
  const titleId = useId()
  const { appUpdateState, updateAppUpdateState } = useAppUpdateState()
  const { info } = appUpdateState

  const isNewer =
    !!info && !!valid(info.version) && !!valid(__APP_RELEASE_VERSION__) && gt(info.version, __APP_RELEASE_VERSION__)
  if (!appUpdateState.available || !info || !isNewer || appUpdateState.dismissedVersion === info.version) return null

  const summary =
    typeof info.releaseNotes === 'string' ? summarizeReleaseNotes(info.releaseNotes)?.replace(/[`*]/g, '') : undefined

  const dismiss = () => updateAppUpdateState({ dismissedVersion: info.version })

  const openDialog = () => {
    dismiss()
    void import('@renderer/components/UpdateDialogPopup')
      .then(({ default: UpdateDialogPopup }) => UpdateDialogPopup.show({ releaseInfo: info }))
      .catch((error: unknown) => logger.error('Failed to open the update dialog', error as Error))
  }

  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        'fixed right-4 bottom-4 z-40 w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-border text-popover-foreground shadow-lg [-webkit-app-region:no-drag]',
        ERA_SOLID_SURFACE_CLASS
      )}>
      <div role="status" className="flex items-center gap-3 p-3.5">
        <img src={getBrandAssets().appIcon} alt="" className="size-11 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p id={titleId} className="m-0 font-semibold text-sm">
            {t('update.era.card.title', { version: info.version })}
          </p>
          {summary && <p className="m-0 mt-0.5 line-clamp-2 text-muted-foreground text-xs">{summary}</p>}
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-border border-t px-3.5 py-2.5">
        <Button variant="ghost" className="mr-auto text-primary" onClick={openDialog}>
          {t('update.era.card.whats_new')}
        </Button>
        <Button variant="outline" onClick={dismiss}>
          {t('update.later')}
        </Button>
        <Button className={ERA_PRIMARY_BUTTON_CLASS} onClick={openDialog}>
          {t('update.era.card.update')}
        </Button>
      </div>
    </section>
  )
}
