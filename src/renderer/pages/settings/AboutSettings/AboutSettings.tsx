import { useLocation, useNavigate, useSearch } from '@tanstack/react-router'
import { debounce } from 'es-toolkit/compat'
import { Activity, Archive, Bug, Building, Github, Globe, MessageText, OpenBook, RssFeed, Star } from 'iconoir-react'
import type { FC, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Badge,
  Button,
  CircularProgress,
  Divider,
  IndicatorLight,
  ScrollArea,
  SegmentedControl,
  Switch,
  Tooltip
} from '@cherrystudio/ui'
import { usePreference } from '@data/hooks/usePreference'
import { getBrandAssets } from '@renderer/components/brand/brandAssets'
import { BrandWordmark } from '@renderer/components/brand/BrandLogo'
import { DoctorPopup } from '@renderer/components/doctor'
import { openConnectionCheck } from '@renderer/components/failure/failureActions'
import FeedbackDialog from '@renderer/components/feedback/FeedbackDialog'
import LogoAvatar from '@renderer/components/icons/LogoAvatar'
import {
  SettingGroup,
  SettingRow,
  SettingRowTitle,
  SettingsContentColumn
} from '@renderer/components/SettingsPrimitives'
import { UpgradeReleaseNotes } from '@renderer/components/UpgradeReleaseNotes'
import { useAppUpdateState } from '@renderer/hooks/useAppUpdateState'
import { useOpenReleaseNotes } from '@renderer/hooks/useOpenReleaseNotes'
import { useTheme } from '@renderer/hooks/useTheme'
import i18n from '@renderer/i18n/resolver'
import { ipcApi } from '@renderer/ipc'
import { toast } from '@renderer/services/toast'
import { openExternalWebsite } from '@renderer/services/website'
import { CLEARED_UPDATE_STATE } from '@renderer/utils/eraUpdate'
import { cn } from '@renderer/utils/style'
import { UpgradeChannel } from '@shared/data/preference/preferenceTypes'
import { getActiveBrand } from '@shared/utils/brand'
import { DOCTOR_OPEN_QUERY_PARAM, type DoctorPanel } from '@shared/utils/doctor'

import { EraReleaseList } from './EraReleaseList'
import { EraUpdateStatus } from './EraUpdateStatus'

const activeBrand = getActiveBrand()
const brandAssets = getBrandAssets(activeBrand.id)

const AboutSettings: FC = () => {
  const [autoCheckUpdate, setAutoCheckUpdate] = usePreference('app.dist.auto_update.enabled')
  const [testPlan, setTestPlan] = usePreference('app.dist.test_plan.enabled')
  const [testChannel, setTestChannel] = usePreference('app.dist.test_plan.channel')

  const [version, setVersion] = useState('')
  const [isPortable, setIsPortable] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const { t } = useTranslation()
  const { theme } = useTheme()
  const showReleases = useOpenReleaseNotes()
  const location = useLocation()
  const navigate = useNavigate()
  const search: Partial<Record<typeof DOCTOR_OPEN_QUERY_PARAM, DoctorPanel>> = useSearch({ strict: false })
  const consumedDoctorPanelRef = useRef<DoctorPanel | undefined>(undefined)

  const { appUpdateState, updateAppUpdateState, checkForUpdate } = useAppUpdateState(async (releaseInfo) => {
    const { default: UpdateDialogPopup } = await import('@renderer/components/UpdateDialogPopup')
    return UpdateDialogPopup.show({ releaseInfo })
  })

  useEffect(() => {
    const initialPanel = search[DOCTOR_OPEN_QUERY_PARAM]
    if (!initialPanel) {
      consumedDoctorPanelRef.current = undefined
      return
    }
    if (consumedDoctorPanelRef.current === initialPanel) return
    consumedDoctorPanelRef.current = initialPanel

    void navigate({
      to: location.pathname,
      search: (previous: Record<string, unknown>) => {
        const remaining = { ...previous }
        delete remaining[DOCTOR_OPEN_QUERY_PARAM]
        return remaining
      },
      replace: true
    })
    void DoctorPopup.show({ initialPanel })
  }, [location.pathname, navigate, search])

  const onCheckUpdate = debounce(checkForUpdate, 2000, { leading: true, trailing: false })

  const onOpenWebsite = (url: string) => {
    void openExternalWebsite(url)
  }

  const debug = async () => {
    await ipcApi.request('system.toggle_dev_tools')
  }

  const showEnterprise = async () => {
    onOpenWebsite(activeBrand.enterpriseUrl)
  }

  const currentChannelByVersion =
    [
      { pattern: `-${UpgradeChannel.BETA}.`, channel: UpgradeChannel.BETA },
      { pattern: `-${UpgradeChannel.RC}.`, channel: UpgradeChannel.RC }
    ].find(({ pattern }) => version.includes(pattern))?.channel || UpgradeChannel.LATEST

  const handleTestChannelChange = async (value: UpgradeChannel) => {
    if (testPlan && currentChannelByVersion !== UpgradeChannel.LATEST && value !== currentChannelByVersion) {
      toast.warning(t('settings.general.test_plan.version_channel_not_match'))
    }
    void setTestChannel(value)
    updateAppUpdateState({
      available: false,
      info: null,
      downloaded: false,
      checking: false,
      downloading: false,
      downloadProgress: 0
    })
  }

  const getAvailableTestChannels = () => {
    return [
      {
        tooltip: t('settings.general.test_plan.rc_version_tooltip'),
        label: t('settings.general.test_plan.rc_version'),
        value: UpgradeChannel.RC
      },
      {
        tooltip: t('settings.general.test_plan.beta_version_tooltip'),
        label: t('settings.general.test_plan.beta_version'),
        value: UpgradeChannel.BETA
      }
    ]
  }

  const handleEraChannelChange = async (value: UpgradeChannel) => {
    // The updater derives the channel from the test-plan pair, so Era drives it here:
    // "stable" disables the plan, "pre-release" turns it on with RC.
    await Promise.all([setTestChannel(value), setTestPlan(value !== UpgradeChannel.LATEST)])
    updateAppUpdateState({ ...CLEARED_UPDATE_STATE, checkedAt: undefined })
    await checkForUpdate()
  }

  const handleSetTestPlan = (value: boolean) => {
    void setTestPlan(value)
    updateAppUpdateState({
      available: false,
      info: null,
      downloaded: false,
      checking: false,
      downloading: false,
      downloadProgress: 0
    })

    if (value === true) {
      void setTestChannel(getTestChannel())
    }
  }

  const getTestChannel = () => {
    if (testChannel === UpgradeChannel.LATEST) {
      return UpgradeChannel.RC
    }
    return testChannel
  }

  useEffect(() => {
    void (async () => {
      const appInfo = await ipcApi.request('app.get_info')
      setVersion(appInfo.version)
      setIsPortable(appInfo.isPortable)
    })()
  }, [])

  const onOpenDocs = () => {
    if (activeBrand.id !== 'cherry') {
      void openExternalWebsite(activeBrand.docsUrl)
      return
    }
    const isChinese = i18n.language.startsWith('zh')
    void openExternalWebsite(isChinese ? 'https://cherryai.com.cn/docs' : 'https://cherryai.com/docs')
  }

  const testChannels = getAvailableTestChannels()
  const isEra = activeBrand.id === 'era'
  // Cherry's portable build does not update itself; Era's does.
  const showUpdates = !isPortable || isEra
  const isUpdateReady = appUpdateState.available && appUpdateState.downloaded && !appUpdateState.downloading
  return (
    <SettingsContentColumn theme={theme}>
      <SettingGroup theme={theme}>
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              aria-label={t('settings.about.repository')}
              onClick={() => onOpenWebsite(activeBrand.repositoryUrl)}
              className="relative cursor-pointer">
              <span aria-hidden="true">
                {appUpdateState.downloading && appUpdateState.downloadProgress > 0 && (
                  <div className="pointer-events-none absolute -top-0.5 -left-0.5">
                    <CircularProgress
                      value={appUpdateState.downloadProgress}
                      size={76}
                      strokeWidth={4}
                      shape="square"
                      className="stroke-transparent"
                      progressClassName="stroke-primary"
                    />
                  </div>
                )}
                <LogoAvatar logo={brandAssets.appIcon} size={72} className="rounded-2xl shadow-md" alt="" />
              </span>
            </button>

            <div className="flex min-h-18 flex-col items-start justify-center">
              {activeBrand.id === 'era' ? (
                <BrandWordmark markHeight={20} className="mb-1 gap-2" />
              ) : (
                <div className="mb-1 text-lg font-bold text-foreground">{activeBrand.productName}</div>
              )}
              <div className="text-muted-foreground text-sm">{t('settings.about.description')}</div>
              <button
                type="button"
                aria-label={t('settings.about.releases.title')}
                onClick={() => onOpenWebsite(activeBrand.releasesUrl)}
                className="mt-1.5">
                <Badge className="cursor-pointer rounded-md border-primary/20 bg-primary/10 px-1.5 py-0 text-[11px] leading-4 text-primary transition-colors hover:bg-primary/15">
                  v{version}
                </Badge>
              </button>
              {isEra && <EraUpdateStatus state={appUpdateState} />}
            </div>
          </div>

          {showUpdates && (
            <div className="flex shrink-0 items-center justify-end">
              <Button
                size="sm"
                variant={isUpdateReady ? 'default' : 'outline'}
                loading={appUpdateState.checking}
                onClick={onCheckUpdate}
                disabled={appUpdateState.downloading && !isEra}
                className={cn(
                  'w-fit! min-w-0! shrink-0',
                  isUpdateReady &&
                    'bg-success text-primary-foreground hover:bg-success/90 dark:bg-success dark:text-primary-foreground dark:hover:bg-success/90'
                )}>
                {appUpdateState.downloading
                  ? t('settings.about.downloading')
                  : appUpdateState.available
                    ? t('settings.about.checkUpdate.available')
                    : t('settings.about.checkUpdate.label')}
              </Button>
            </div>
          )}
        </div>

        {showUpdates && (
          <>
            <Divider className="my-3" />
            <SettingRow id="setting-about-auto-check-update" className="scroll-mt-6 gap-3">
              <SettingRowTitle>{t('settings.general.auto_check_update.title')}</SettingRowTitle>
              <Switch checked={autoCheckUpdate} onCheckedChange={(v) => setAutoCheckUpdate(v)} />
            </SettingRow>

            <Divider className="my-3" />
            {isEra ? (
              <>
                <SettingRow className="flex-nowrap gap-6">
                  <div className="min-w-0">
                    <SettingRowTitle>{t('settings.about.channel.title')}</SettingRowTitle>
                    <p className="m-0 mt-1 text-muted-foreground text-xs">{t('settings.about.channel.hint')}</p>
                  </div>
                  <SegmentedControl<UpgradeChannel>
                    value={testPlan ? UpgradeChannel.RC : UpgradeChannel.LATEST}
                    onValueChange={(value) => void handleEraChannelChange(value)}
                    options={[
                      { value: UpgradeChannel.LATEST, label: t('settings.about.channel.stable') },
                      { value: UpgradeChannel.RC, label: t('settings.about.channel.prerelease') }
                    ]}
                    size="sm"
                  />
                </SettingRow>
                <Divider className="my-3" />
                <EraReleaseList />
              </>
            ) : (
              <SettingRow className="flex-nowrap gap-6">
                <div className="flex min-w-0 flex-1 items-center justify-between gap-6">
                  <SettingRowTitle>{t('settings.general.test_plan.title')}</SettingRowTitle>
                  {testPlan && (
                    <SegmentedControl<UpgradeChannel>
                      value={getTestChannel()}
                      onValueChange={handleTestChannelChange}
                      options={testChannels.map((option) => ({
                        value: option.value,
                        label: (
                          <Tooltip content={option.tooltip}>
                            <span>{option.label}</span>
                          </Tooltip>
                        )
                      }))}
                      size="sm"
                    />
                  )}
                </div>
                <Tooltip
                  content={t('settings.general.test_plan.tooltip')}
                  classNames={{ placeholder: 'inline-flex items-center' }}>
                  <Switch className="shrink-0" checked={testPlan} onCheckedChange={(v) => handleSetTestPlan(v)} />
                </Tooltip>
              </SettingRow>
            )}
          </>
        )}
      </SettingGroup>

      {/* Era shows what changed in its update window. */}
      {!isEra && appUpdateState.info && appUpdateState.available && (
        <SettingGroup theme={theme}>
          <SettingRow className="gap-3">
            <SettingRowTitle className="gap-2.5">
              {t('settings.about.updateAvailable', { version: appUpdateState.info.version })}
              <IndicatorLight color="var(--success)" />
            </SettingRowTitle>
          </SettingRow>
          <Divider className="my-3" />
          <ScrollArea
            contentProps={{ className: 'pr-2' }}
            viewportProps={{ className: 'overflow-x-hidden' }}
            className="max-h-96">
            <UpgradeReleaseNotes releaseInfo={appUpdateState.info} />
          </ScrollArea>
        </SettingGroup>
      )}

      <SettingGroup theme={theme}>
        <AboutActionRow
          icon={<OpenBook className="size-4.5" strokeWidth={1.65} />}
          title={t('docs.title')}
          actionLabel={t('settings.about.website.button')}
          onAction={onOpenDocs}
        />
        <Divider className="my-3" />
        <AboutActionRow
          icon={<RssFeed className="size-4.5" strokeWidth={1.65} />}
          title={t('settings.about.releases.title')}
          actionLabel={t('settings.about.releases.button')}
          onAction={showReleases}
        />
        <Divider className="my-3" />
        <AboutActionRow
          icon={<Globe className="size-4.5" strokeWidth={1.65} />}
          title={t('settings.about.website.title')}
          actionLabel={t('settings.about.website.button')}
          onAction={() =>
            onOpenWebsite(
              activeBrand.id === 'cherry'
                ? i18n.language.startsWith('zh')
                  ? 'https://cherryai.com.cn'
                  : 'https://cherryai.com'
                : activeBrand.websiteUrl
            )
          }
        />
        <Divider className="my-3" />
        <AboutActionRow
          icon={<Github className="size-4.5" strokeWidth={1.65} />}
          title={t('settings.about.repository.title')}
          actionLabel={
            <>
              <Star aria-hidden="true" className="size-3.5 text-foreground-tertiary" strokeWidth={1.7} />
              {t('settings.about.repository.button')}
            </>
          }
          onAction={() => onOpenWebsite(activeBrand.repositoryUrl)}
        />
        <Divider className="my-3" />
        <AboutActionRow
          icon={<MessageText className="size-4.5" strokeWidth={1.65} />}
          title={t('settings.about.feedback.title')}
          actionLabel={t('settings.about.feedback.button')}
          onAction={() => setFeedbackOpen(true)}
        />
        <Divider className="my-3" />
        {activeBrand.features.dialogistAuth && (
          <>
            <AboutActionRow
              id="setting-about-connection-check"
              icon={<Activity className="size-4.5" strokeWidth={1.65} />}
              title={t('connection_check.title')}
              actionLabel={t('connection_check.action.open')}
              onAction={openConnectionCheck}
            />
            <Divider className="my-3" />
          </>
        )}
        {!activeBrand.features.cherryServices && (
          <>
            <AboutActionRow
              id="setting-about-error-report"
              icon={<Archive className="size-4.5" strokeWidth={1.65} />}
              title={t('error_report.title')}
              actionLabel={t('error_report.action')}
              onAction={() => void DoctorPopup.show({ initialPanel: 'report' })}
            />
            <Divider className="my-3" />
          </>
        )}
        <AboutActionRow
          icon={<Building className="size-4.5" strokeWidth={1.65} />}
          title={t('settings.about.enterprise.title')}
          actionLabel={t('settings.about.website.button')}
          onAction={showEnterprise}
        />
        <Divider className="my-3" />
        <AboutActionRow
          id="setting-about-debug-tools"
          icon={<Bug className="size-4.5" strokeWidth={1.65} />}
          title={t('settings.about.debug.title')}
          actionLabel={t('settings.about.debug.open')}
          onAction={debug}
        />
      </SettingGroup>
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </SettingsContentColumn>
  )
}

function AboutActionRow({
  actionLabel,
  icon,
  id,
  onAction,
  title
}: {
  actionLabel: ReactNode
  icon: ReactNode
  id?: string
  onAction: () => void | Promise<void>
  title: string
}) {
  return (
    <SettingRow id={id} className={id ? 'scroll-mt-6 gap-3' : 'gap-3'}>
      <SettingRowTitle className="gap-2.5">
        {icon}
        {title}
      </SettingRowTitle>
      <Button size="sm" onClick={() => void onAction()} variant="outline">
        {actionLabel}
      </Button>
    </SettingRow>
  )
}

export default AboutSettings
