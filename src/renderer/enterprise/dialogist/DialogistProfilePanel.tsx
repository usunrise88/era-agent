import {
  Activity,
  Building2,
  CheckCircle2,
  ExternalLink,
  LogIn,
  LogOut,
  RefreshCw,
  Server,
  ShieldCheck,
  XCircle
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Avatar,
  AvatarFallback,
  Button,
  ColFlex,
  ConfirmDialog,
  Input,
  RowFlex,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton
} from '@cherrystudio/ui'
import { loginFailureKind, openConnectionCheck } from '@renderer/components/failure/failureActions'
import { FailureNotice } from '@renderer/components/failure/FailureNotice'
import { openExternalWebsite } from '@renderer/services/website'
import { DIALOGIST_DEFAULT_ISSUER_URL } from '@shared/data/presets/dialogist'

import { getInitials, useDialogistAuth } from './useDialogistAuth'

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function ServiceStatusRow({
  name,
  enabled,
  endpoint,
  detail
}: {
  name: string
  enabled: boolean
  endpoint: string | null
  detail?: string | null
}) {
  const { t } = useTranslation()

  return (
    <div className="flex items-start justify-between gap-4 border-border-subtle border-t py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm text-foreground">{name}</span>
          {detail ? <span className="text-muted-foreground text-xs">· {detail}</span> : null}
        </div>
        <div className="truncate font-mono text-muted-foreground text-xs">
          {endpoint || t('dialogist.provisioning.not_configured')}
        </div>
      </div>
      <span
        className={
          enabled
            ? 'inline-flex shrink-0 items-center gap-1 rounded-full border border-success-border bg-success-subtle px-2 py-0.5 font-medium text-success-subtle-foreground text-xs'
            : 'inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 font-medium text-muted-foreground text-xs'
        }>
        {enabled ? (
          <CheckCircle2 className="size-3 shrink-0" aria-hidden />
        ) : (
          <XCircle className="size-3 shrink-0" aria-hidden />
        )}
        {t(enabled ? 'dialogist.provisioning.enabled' : 'dialogist.provisioning.disabled')}
      </span>
    </div>
  )
}

export function DialogistProfilePanel() {
  const { t } = useTranslation()
  const {
    state,
    isLoading,
    pendingAction,
    actionError,
    isAuthorizing,
    login,
    cancelLogin,
    logout,
    setIssuer,
    switchOrg,
    refreshProvisioning
  } = useDialogistAuth(true)

  const [issuerDraft, setIssuerDraft] = useState(DIALOGIST_DEFAULT_ISSUER_URL as string)
  const [issuerValidationError, setIssuerValidationError] = useState<string | null>(null)
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)

  useEffect(() => {
    if (state?.issuerUrl) {
      setIssuerDraft(state.issuerUrl)
    }
  }, [state?.issuerUrl])

  if (isLoading && !state) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-4">
            <Skeleton className="size-14 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
          </div>
        </div>
      </div>
    )
  }

  const currentIssuer = state?.issuerUrl ?? DIALOGIST_DEFAULT_ISSUER_URL
  const handleSignIn = async () => {
    const trimmed = issuerDraft.trim() || DIALOGIST_DEFAULT_ISSUER_URL
    if (!isValidHttpUrl(trimmed)) {
      setIssuerValidationError(t('dialogist.auth.invalid_issuer'))
      return
    }
    setIssuerValidationError(null)
    await login({ issuerUrl: trimmed })
  }

  const handleIssuerCommit = async () => {
    const trimmed = issuerDraft.trim() || DIALOGIST_DEFAULT_ISSUER_URL
    if (!isValidHttpUrl(trimmed)) {
      setIssuerValidationError(t('dialogist.auth.invalid_issuer'))
      return
    }
    setIssuerValidationError(null)
    if (trimmed !== currentIssuer) {
      await setIssuer(trimmed)
    }
  }

  if (state?.phase !== 'signed-in') {
    return (
      <div className="space-y-6" data-testid="dialogist-profile-signed-out">
        <div className="rounded-xl border border-border bg-card p-6">
          <ColFlex className="gap-5">
            <RowFlex className="items-center gap-3.5">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-foreground">
                <ShieldCheck className="size-5" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold text-base text-foreground">{t('dialogist.profile.title')}</h2>
                <p className="mt-0.5 text-muted-foreground text-xs">{t('dialogist.profile.subtitle_signed_out')}</p>
              </div>
            </RowFlex>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="dialogist-issuer-input" className="font-medium text-foreground text-xs">
                  {t('dialogist.auth.issuer_label')}
                </label>
                {issuerDraft.trim() !== DIALOGIST_DEFAULT_ISSUER_URL ? (
                  <button
                    type="button"
                    className="cursor-pointer border-0 bg-transparent p-0 text-link text-xs hover:underline"
                    onClick={() => {
                      setIssuerDraft(DIALOGIST_DEFAULT_ISSUER_URL)
                      setIssuerValidationError(null)
                      void setIssuer(DIALOGIST_DEFAULT_ISSUER_URL)
                    }}>
                    {t('dialogist.auth.reset_issuer')}
                  </button>
                ) : null}
              </div>
              <Input
                id="dialogist-issuer-input"
                type="url"
                value={issuerDraft}
                disabled={isAuthorizing}
                placeholder={DIALOGIST_DEFAULT_ISSUER_URL}
                onChange={(event) => {
                  setIssuerDraft(event.target.value)
                  if (issuerValidationError) setIssuerValidationError(null)
                }}
                onBlur={() => void handleIssuerCommit()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void handleSignIn()
                  }
                }}
              />
              <p className="text-muted-foreground text-xs">{t('dialogist.auth.issuer_hint')}</p>
            </div>

            {issuerValidationError ? (
              <div
                role="alert"
                className="rounded-lg border border-error-border bg-error-subtle px-3 py-2 text-error-subtle-foreground text-xs">
                {issuerValidationError}
              </div>
            ) : actionError ? (
              <FailureNotice error={actionError} kind={loginFailureKind(actionError)} />
            ) : state?.sessionExpiredError ? (
              <FailureNotice
                error={state.sessionExpiredError}
                kind="dialogist_signed_out"
                title={t('failure.dialogist_signed_out.expired')}
              />
            ) : null}

            <RowFlex className="items-center gap-2">
              <Button type="button" loading={isAuthorizing} onClick={() => void handleSignIn()}>
                {!isAuthorizing ? <LogIn className="size-4" aria-hidden /> : null}
                {t(isAuthorizing ? 'dialogist.auth.signing_in' : 'dialogist.auth.sign_in_button')}
              </Button>
              {isAuthorizing ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pendingAction === 'cancel'}
                  onClick={() => void cancelLogin()}>
                  {t('common.cancel')}
                </Button>
              ) : null}
              <Button type="button" variant="ghost" onClick={() => void openConnectionCheck()}>
                {t('connection_check.action.open')}
              </Button>
            </RowFlex>
          </ColFlex>
        </div>
      </div>
    )
  }

  const provisioning = state.provisioning
  const profile = provisioning?.profile
  const activeOrg = profile?.active_org ?? null
  const orgs = profile?.orgs ?? []
  const displayName = profile?.name || profile?.email || t('dialogist.profile.title')
  const portalUrl = provisioning?.installation.portal_url || state.issuerUrl
  const isRefreshing = pendingAction === 'refresh' || state.provisioningStatus === 'loading'
  const isSwitchingOrg = pendingAction === 'switch_org'
  const isLoggingOut = pendingAction === 'logout'

  return (
    <div className="space-y-6" data-testid="dialogist-profile-signed-in">
      <div className="rounded-xl border border-border bg-card p-5">
        <RowFlex className="items-center gap-4">
          <Avatar className="size-14 shrink-0 border border-border bg-muted">
            <AvatarFallback className="bg-muted font-semibold text-base text-foreground">
              {getInitials(profile?.name, profile?.email)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 space-y-1">
            <RowFlex className="flex-wrap items-center gap-2">
              <h2 className="truncate font-semibold text-base text-foreground">{displayName}</h2>
              {activeOrg ? (
                <span className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 font-medium text-foreground text-xs">
                  {activeOrg.role}
                </span>
              ) : null}
              {activeOrg?.status === 'suspended' ? (
                <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-subtle px-2 py-0.5 font-medium text-warning-subtle-foreground text-xs">
                  {t('dialogist.org.suspended')}
                </span>
              ) : null}
            </RowFlex>
            {profile?.email ? <p className="truncate text-muted-foreground text-sm">{profile.email}</p> : null}
            <p className="flex items-center gap-1.5 truncate text-foreground-tertiary text-xs">
              <Server className="size-3 shrink-0" aria-hidden />
              <span>{state.issuerUrl}</span>
            </p>
          </div>
        </RowFlex>
      </div>

      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <Building2 className="size-4 text-muted-foreground" aria-hidden />
              <h3 className="font-semibold text-sm text-foreground">{t('dialogist.org.title')}</h3>
            </div>
            <p className="text-muted-foreground text-xs">
              {activeOrg
                ? t('dialogist.org.active_summary', { name: activeOrg.name, role: activeOrg.role })
                : t('dialogist.org.none')}
            </p>
          </div>

          {orgs.length > 1 ? (
            <Select
              value={activeOrg?.id ?? state.activeOrgId ?? ''}
              disabled={isSwitchingOrg}
              onValueChange={(orgId) => void switchOrg(orgId)}>
              <SelectTrigger className="w-60" aria-label={t('dialogist.org.switch_label')}>
                <SelectValue placeholder={t('dialogist.org.switch_placeholder')} />
              </SelectTrigger>
              <SelectContent>
                {orgs.map((org) => (
                  <SelectItem key={org.id} value={org.id}>
                    {org.name} ({org.role})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-sm text-foreground">{t('dialogist.provisioning.title')}</h3>
            <p className="mt-0.5 text-muted-foreground text-xs">
              {state.provisioningStatus === 'ready'
                ? t('dialogist.provisioning.status_ready')
                : state.provisioningStatus === 'loading'
                  ? t('dialogist.provisioning.status_loading')
                  : state.provisioningStatus === 'error'
                    ? t('dialogist.provisioning.status_error')
                    : t('dialogist.provisioning.status_idle')}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={isRefreshing}
            onClick={() => void refreshProvisioning()}>
            {!isRefreshing ? <RefreshCw className="size-3.5" aria-hidden /> : null}
            {t('dialogist.provisioning.refresh')}
          </Button>
        </div>

        {state.provisioningError ? (
          <FailureNotice
            className="mb-3"
            error={state.provisioningError}
            source="dialogist"
            retry={refreshProvisioning}
          />
        ) : null}

        {provisioning ? (
          <div>
            <ServiceStatusRow
              name="AI Gateway"
              enabled={provisioning.ai_gateway.enabled}
              endpoint={provisioning.ai_gateway.base_url}
              detail={provisioning.ai_gateway.default_model}
            />
            <ServiceStatusRow
              name="Atlas"
              enabled={provisioning.atlas.enabled}
              endpoint={provisioning.atlas.base_url}
              detail={provisioning.atlas.roles.length > 0 ? provisioning.atlas.roles.join(', ') : null}
            />
            <ServiceStatusRow name="MCP" enabled={provisioning.mcp.enabled} endpoint={provisioning.mcp.url} />
          </div>
        ) : (
          <p className="py-2 text-muted-foreground text-xs">{t('dialogist.provisioning.empty')}</p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-border-subtle border-t pt-4">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void openExternalWebsite(portalUrl)}>
            <ExternalLink className="size-3.5" aria-hidden />
            {t('dialogist.profile.open_portal')}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void openConnectionCheck()}>
            <Activity className="size-3.5" aria-hidden />
            {t('connection_check.action.open')}
          </Button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={isLoggingOut}
          onClick={() => setLogoutConfirmOpen(true)}>
          {!isLoggingOut ? <LogOut className="size-3.5 text-muted-foreground" aria-hidden /> : null}
          {t('dialogist.auth.logout')}
        </Button>
      </div>

      <ConfirmDialog
        contentClassName="gap-3 p-4 sm:max-w-sm"
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        title={<span className="wrap-anywhere leading-snug">{t('dialogist.auth.logout_confirm_title')}</span>}
        description={<span className="text-foreground">{t('dialogist.auth.logout_confirm_description')}</span>}
        cancelText={t('common.cancel')}
        confirmText={t('dialogist.auth.logout')}
        confirmLoading={isLoggingOut}
        destructive
        onConfirm={logout}
      />
    </div>
  )
}
