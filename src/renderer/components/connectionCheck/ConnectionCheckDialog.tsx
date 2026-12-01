import { CircleCheck, CircleMinus, CircleX, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@cherrystudio/ui'
import { loggerService } from '@logger'
import { getBrandAssets } from '@renderer/components/brand/brandAssets'
import {
  FAILURE_ACTION_LABEL_KEYS,
  type FailureActionId,
  failureDetails,
  openFailureReport,
  runFailureAction
} from '@renderer/components/failure/failureActions'
import { ipcApi } from '@renderer/ipc'
import { openSettingsTab } from '@renderer/services/mainWindowNavigation'
import { ERA_PRIMARY_BUTTON_CLASS, ERA_SOLID_SURFACE_CLASS } from '@renderer/utils/eraUpdate'
import { cn } from '@renderer/utils/style'
import type { SettingsPath } from '@shared/data/types/settingsPath'
import type { ConnectionCheckItem, ConnectionCheckResult, ModelTrialResult } from '@shared/ipc/schemas/diagnostics'
import { getActiveBrand } from '@shared/utils/brand'
import { getMcpServerDisplayName } from '@shared/utils/mcp'

const logger = loggerService.withContext('ConnectionCheckDialog')

const STATUS_ICONS = {
  ok: { Icon: CircleCheck, className: 'text-success', labelKey: 'connection_check.status.ok' },
  warning: { Icon: TriangleAlert, className: 'text-warning', labelKey: 'connection_check.status.warning' },
  error: { Icon: CircleX, className: 'text-error', labelKey: 'connection_check.status.error' },
  off: { Icon: CircleMinus, className: 'text-muted-foreground', labelKey: 'connection_check.status.off' }
} as const

/** Where an item is put right, if a settings page is the place. */
function itemLink(item: ConnectionCheckItem): SettingsPath | undefined {
  const needsAttention = item.status === 'warning' || item.status === 'error'
  switch (item.id) {
    case 'dialogist':
      return ['no_org', 'suspended'].includes(item.state) ? '/settings/profile' : undefined
    case 'model':
      return ['no_model', 'not_listed', 'no_gateway'].includes(item.state) ? '/settings/model' : undefined
    case 'atlas':
      return needsAttention && item.state !== 'needs_sign_in' ? '/settings/profile' : undefined
    case 'mcp':
      return needsAttention || item.state === 'none' ? '/settings/mcp/servers' : undefined
    case 'proxy':
      return needsAttention ? '/settings/general' : undefined
    case 'update':
      return '/settings/about'
    default:
      return undefined
  }
}

/** What to do about a state that is not a failure; failures carry their own hint. */
const HINT_KEYS: Readonly<Record<string, string>> = {
  'dialogist.no_org': 'connection_check.hint.no_org',
  'dialogist.suspended': 'connection_check.hint.suspended',
  'model.no_model': 'connection_check.hint.model',
  'model.not_listed': 'connection_check.hint.model',
  'model.no_gateway': 'connection_check.hint.model',
  'web_session.unsupported': 'connection_check.hint.web_session',
  'web_session.misaddressed': 'connection_check.hint.web_session',
  'mcp.stopped': 'failure.mcp.stopped_hint',
  'mcp.connecting': 'connection_check.hint.connecting',
  'proxy.apply_failed': 'connection_check.hint.proxy',
  'proxy.custom_without_url': 'connection_check.hint.proxy',
  'proxy.system_read_failed': 'connection_check.hint.proxy'
}

const needsSignIn = (item: ConnectionCheckItem) =>
  item.failure === 'dialogist_signed_out' ||
  (item.id === 'dialogist' && ['failed', 'refresh_failing'].includes(item.state)) ||
  (item.id === 'web_session' && item.state === 'refused')

function Details({ text }: { text: string }) {
  const { t } = useTranslation()
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{t('common.detail')}</summary>
      <pre className="selectable mt-1 mb-0 max-h-32 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-[11px] leading-4 break-words whitespace-pre-wrap">
        {text}
      </pre>
    </details>
  )
}

export function ConnectionCheckDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? i18n.language
  const brand = getActiveBrand()
  const [result, setResult] = useState<ConnectionCheckResult | null>(null)
  const [checking, setChecking] = useState(true)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [trial, setTrial] = useState<ModelTrialResult | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const latestRun = useRef(0)

  const check = useCallback(async () => {
    const run = ++latestRun.current
    setChecking(true)
    setCheckError(null)
    try {
      const next = await ipcApi.request('diagnostics.connection.check')
      if (run === latestRun.current) setResult(next)
    } catch (error) {
      logger.error('Failed to check the connections', error as Error)
      if (run === latestRun.current) setCheckError(failureDetails(error))
    } finally {
      if (run === latestRun.current) setChecking(false)
    }
  }, [])

  useEffect(() => {
    void check()
  }, [check])

  /** Runs a repair, then reads the state again. */
  const repair = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id)
    try {
      await work()
    } catch (error) {
      // The repeated check shows where things stand.
      logger.warn('A repair from the connection check failed', { action: id, error })
    } finally {
      setBusy(null)
      void check()
    }
  }

  const runTrial = async () => {
    setBusy('trial')
    try {
      setTrial(await ipcApi.request('diagnostics.connection.trial_model'))
    } catch (error) {
      logger.error('Failed to try the model', error as Error)
      setTrial({ checkedAt: Date.now(), modelName: '', failure: 'unknown', error: failureDetails(error) })
    } finally {
      setBusy(null)
    }
  }

  const goTo = (path: SettingsPath) => {
    onClose()
    openSettingsTab(path)
  }

  const values = (item: ConnectionCheckItem): Record<string, string | number> => {
    const { expiresAt, channel, ...rest } = item.values ?? {}
    return {
      ...rest,
      ...(typeof expiresAt === 'number' && {
        until: new Date(expiresAt).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })
      }),
      ...(channel !== undefined && {
        channel: t(channel === 'latest' ? 'settings.about.channel.stable' : 'settings.about.channel.prerelease')
      })
    }
  }

  const summary = (item: ConnectionCheckItem) => {
    if (item.state === 'failed' && item.failure) return t(`failure.${item.failure}.title`)
    if (item.state === 'needs_sign_in') return t('connection_check.needs_sign_in')
    if (item.id === 'mcp' && item.state !== 'none') return t('connection_check.state.mcp.count', values(item))
    if (item.id === 'update') {
      const build =
        item.state === 'portable'
          ? t('update.era.dialog.portable')
          : item.state === 'installer'
            ? t('error_report.installer')
            : t('connection_check.build.development')
      return t('connection_check.state.update', { ...values(item), build })
    }
    return t(`connection_check.state.${item.id}.${item.state}`, values(item))
  }

  const hint = (item: ConnectionCheckItem) => {
    const own = HINT_KEYS[`${item.id}.${item.state}`]
    if (own) return t(own)
    return item.failure ? t(`failure.${item.failure}.hint`) : null
  }

  const report = () => {
    const lines = (result?.items ?? [])
      .filter((item) => item.status === 'error' || item.status === 'warning')
      .map((item) => `${t(`connection_check.item.${item.id}`)}: ${summary(item)}`)
    onClose()
    void openFailureReport([t('connection_check.title'), ...lines].join('\n'))
  }

  const signInButton = (key: string) => (
    <Button
      size="sm"
      variant="outline"
      loading={busy === key}
      disabled={busy !== null}
      onClick={() => void repair(key, () => runFailureAction('sign_in' satisfies FailureActionId))}>
      {t(FAILURE_ACTION_LABEL_KEYS.sign_in)}
    </Button>
  )

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        closeLabel={t('common.close')}
        className={cn('flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-[560px]', ERA_SOLID_SURFACE_CLASS)}>
        <DialogHeader className="flex-row items-center gap-3 pr-8 text-left">
          <img src={getBrandAssets().appIcon} alt="" className="size-11 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <DialogTitle>{t('connection_check.title')}</DialogTitle>
            <DialogDescription className="mt-1 text-muted-foreground text-xs">
              {checking
                ? t('connection_check.checking')
                : result
                  ? t('connection_check.checked_at', {
                      time: new Date(result.checkedAt).toLocaleTimeString(language),
                      product: brand.productName
                    })
                  : brand.productName}
            </DialogDescription>
          </div>
        </DialogHeader>

        {/* The negative margin keeps focus rings from being clipped by the scroll box. */}
        <div className="-mx-1 min-h-0 overflow-y-auto px-1 text-sm">
          {checkError && (
            <div role="alert">
              <p className="m-0 text-error">{t('connection_check.failed')}</p>
              <Details text={checkError} />
            </div>
          )}
          {!result && checking && (
            <div className="flex justify-center py-8">
              <LoaderCircle
                aria-hidden
                className="size-6 animate-spin text-muted-foreground motion-reduce:animate-none"
              />
            </div>
          )}
          {result && (
            <ul className="m-0 list-none p-0" aria-busy={checking}>
              {result.items.map((item) => {
                const { Icon, className, labelKey } = STATUS_ICONS[item.status]
                const link = itemLink(item)
                const text = hint(item)
                const canTry = item.id === 'model' && ['ok', 'not_listable', 'failed'].includes(item.state)
                return (
                  <li
                    key={item.id}
                    data-item={item.id}
                    data-status={item.status}
                    className="flex gap-3 border-border-subtle border-t py-2.5 first:border-t-0 first:pt-0">
                    <Icon className={cn('mt-0.5 size-4 shrink-0', className)} aria-label={t(labelKey)} role="img" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium leading-5">{t(`connection_check.item.${item.id}`)}</div>
                      <div className="text-xs leading-5 [overflow-wrap:anywhere]">{summary(item)}</div>
                      {text && <div className="text-muted-foreground text-xs leading-5">{text}</div>}
                      {item.error && <Details text={item.error} />}
                      {item.servers && (
                        <ul className="mt-1.5 mb-0 list-none space-y-1 p-0">
                          {item.servers.map((server) => (
                            <li key={server.id} className="rounded-md bg-muted px-2.5 py-1.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate font-medium">{getMcpServerDisplayName(server.name)}</div>
                                  <div className="text-muted-foreground">
                                    {server.retryStopped
                                      ? t('connection_check.server.stopped')
                                      : server.state === 'connected'
                                        ? t('connection_check.server.connected', { tools: server.toolCount })
                                        : t(`settings.mcp.runtimeStatus.${server.state}`)}
                                  </div>
                                </div>
                                {server.state !== 'connected' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="shrink-0"
                                    loading={busy === server.id}
                                    disabled={busy !== null}
                                    onClick={() =>
                                      void repair(server.id, () =>
                                        ipcApi.request('mcp.server.restart', { serverId: server.id })
                                      )
                                    }>
                                    {t('connection_check.action.reconnect')}
                                  </Button>
                                )}
                              </div>
                              {server.error && <Details text={server.error} />}
                            </li>
                          ))}
                        </ul>
                      )}
                      {item.id === 'model' && trial && (
                        <div role="status" className="mt-1.5 rounded-md bg-muted px-2.5 py-1.5 text-xs leading-5">
                          {trial.failure ? (
                            <>
                              <div className="text-error">
                                {t('connection_check.trial.failed', { reason: t(`failure.${trial.failure}.title`) })}
                              </div>
                              <div className="text-muted-foreground">{t(`failure.${trial.failure}.hint`)}</div>
                              {trial.error && <Details text={trial.error} />}
                            </>
                          ) : (
                            t('connection_check.trial.ok', {
                              model: trial.modelName,
                              seconds: ((trial.latencyMs ?? 0) / 1000).toLocaleString(language, {
                                maximumFractionDigits: 1
                              })
                            })
                          )}
                        </div>
                      )}
                      {(needsSignIn(item) || link || canTry) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {needsSignIn(item) && signInButton(`sign_in:${item.id}`)}
                          {canTry && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                loading={busy === 'trial'}
                                disabled={busy !== null}
                                onClick={() => void runTrial()}>
                                {t('connection_check.trial.action')}
                              </Button>
                              <span className="text-muted-foreground text-xs">{t('connection_check.trial.cost')}</span>
                            </>
                          )}
                          {link && (
                            <Button size="sm" variant="ghost" onClick={() => goTo(link)}>
                              {t(
                                link === '/settings/profile'
                                  ? 'failure.action.profile'
                                  : 'error.diagnosis.go_to_settings'
                              )}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <p className="m-0 text-muted-foreground text-xs">{t('connection_check.note')}</p>
        <DialogFooter className="flex-wrap items-center gap-2">
          <Button variant="ghost" className="mr-auto text-primary" onClick={report}>
            {t('error_report.action')}
          </Button>
          <Button variant="outline" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button
            className={ERA_PRIMARY_BUTTON_CLASS}
            loading={checking}
            disabled={checking || busy !== null}
            onClick={() => {
              setTrial(null)
              void check()
            }}>
            {t('connection_check.again')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
