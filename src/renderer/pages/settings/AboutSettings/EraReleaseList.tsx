import { useTranslation } from 'react-i18next'
import { gt, valid } from 'semver'

import { Badge, Button, ScrollArea } from '@cherrystudio/ui'
import { loggerService } from '@logger'
import { SettingRowTitle } from '@renderer/components/SettingsPrimitives'
import { type EraReleaseChoices, useEraReleaseChoices } from '@renderer/hooks/useEraReleaseChoices'
import { ipcApi } from '@renderer/ipc'
import { formatReleaseDate } from '@renderer/utils/eraUpdate'

const logger = loggerService.withContext('EraReleaseList')

type Release = EraReleaseChoices['releases'][number]

/** Published versions; choosing one opens the update window, which confirms before downloading. */
export function EraReleaseList() {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? i18n.language
  const { choices, failed, retry } = useEraReleaseChoices()

  const choose = (version: string) => {
    void import('@renderer/components/UpdateDialogPopup')
      .then(({ default: UpdateDialogPopup }) => UpdateDialogPopup.show({ releaseInfo: null, eraVersion: version }))
      .catch((error: unknown) => logger.error('Failed to open the update dialog', error as Error))
  }

  const openPage = (url: string) => {
    void ipcApi
      .request('system.shell.open_website', url)
      .catch((error: unknown) => logger.error('Failed to open the release page', error as Error))
  }

  const action = (release: Release, currentVersion: string) => {
    if (release.version === currentVersion) {
      return <Badge className="bg-muted">{t('settings.about.versions.current')}</Badge>
    }
    if (!release.installable) {
      return (
        <Button variant="ghost" size="sm" onClick={() => openPage(release.pageUrl)}>
          {t('common.open')}
        </Button>
      )
    }
    const newer = !!valid(currentVersion) && gt(release.version, currentVersion)
    return (
      <Button variant="outline" size="sm" onClick={() => choose(release.version)}>
        {newer ? t('settings.about.versions.install') : t('settings.about.versions.revert')}
      </Button>
    )
  }

  return (
    <div className="space-y-2">
      <SettingRowTitle>{t('settings.about.versions.title')}</SettingRowTitle>
      {failed && (
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <p className="m-0">{t('settings.about.versions.error')}</p>
          <Button variant="ghost" size="sm" onClick={retry}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {!choices && !failed && <p className="m-0 text-muted-foreground text-xs">{t('common.loading')}</p>}
      {choices && (
        <ScrollArea viewportProps={{ className: 'max-h-64' }}>
          <ul className="m-0 list-none divide-y divide-border-subtle p-0">
            {choices.releases.map((release) => (
              <li key={release.version} className="flex items-center justify-between gap-3 py-2 pr-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="truncate font-medium">{release.version}</span>
                    {release.prerelease && (
                      <Badge className="bg-warning-subtle text-warning-subtle-foreground">
                        {t('settings.about.versions.prerelease')}
                      </Badge>
                    )}
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {formatReleaseDate(release.publishedAt, language)}
                  </div>
                </div>
                {action(release, choices.currentVersion)}
              </li>
            ))}
          </ul>
        </ScrollArea>
      )}
    </div>
  )
}
