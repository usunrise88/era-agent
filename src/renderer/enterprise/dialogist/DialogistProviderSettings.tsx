import { CheckCircle2, CircleAlert, LogIn, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@cherrystudio/ui'
import { openSettingsTab } from '@renderer/services/mainWindowNavigation'

import { useDialogistAuth } from './useDialogistAuth'

export default function DialogistProviderSettings() {
  const { t } = useTranslation()
  const { state, isLoading, pendingAction, isAuthorizing, login, cancelLogin, refreshProvisioning } =
    useDialogistAuth(true)

  if (isLoading && !state) {
    return (
      <div className="flex items-center gap-2 pt-3.75 text-foreground-tertiary text-xs">
        <RefreshCw className="size-4 animate-spin" aria-hidden />
        {t('common.loading')}
      </div>
    )
  }

  const isSignedIn = state?.phase === 'signed-in'
  const profile = state?.provisioning?.profile
  const activeOrg = profile?.active_org
  const aiGateway = state?.provisioning?.ai_gateway
  const isRefreshing = pendingAction === 'refresh' || state?.provisioningStatus === 'loading'

  return (
    <div className="flex flex-col gap-3" data-testid="dialogist-provider-settings">
      {isSignedIn ? (
        <div className="flex flex-col gap-3 rounded-lg border border-success-border bg-success-subtle p-3.5 text-success-subtle-foreground">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-medium text-sm">
                {profile?.name || profile?.email || t('dialogist.provider.signed_in')}
              </div>
              {activeOrg ? (
                <div className="text-xs">
                  {t('dialogist.org.active_summary', { name: activeOrg.name, role: activeOrg.role })}
                </div>
              ) : null}
              {aiGateway?.base_url ? (
                <div className="truncate font-mono text-xs opacity-85">{aiGateway.base_url}</div>
              ) : null}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={isRefreshing}
              onClick={() => void refreshProvisioning()}>
              {!isRefreshing ? <RefreshCw className="size-3.5" aria-hidden /> : null}
              {t('dialogist.provider.refresh_button')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-lg border border-info-border bg-info-subtle p-3.5 text-info-subtle-foreground">
          <div className="flex items-start gap-3">
            <CircleAlert className="mt-0.5 size-5 shrink-0 text-info" aria-hidden />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-medium text-sm">{t('dialogist.provider.signed_out_title')}</div>
              <div className="text-xs">{t('dialogist.provider.signed_out_description')}</div>
              {state?.issuerUrl ? <div className="font-mono text-xs opacity-85">{state.issuerUrl}</div> : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" loading={isAuthorizing} onClick={() => void login()}>
              {!isAuthorizing ? <LogIn className="size-4" aria-hidden /> : null}
              {t(isAuthorizing ? 'dialogist.auth.signing_in' : 'dialogist.provider.sign_in_button')}
            </Button>
            {isAuthorizing ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pendingAction === 'cancel'}
                onClick={() => void cancelLogin()}>
                {t('common.cancel')}
              </Button>
            ) : null}
            <Button type="button" variant="ghost" size="sm" onClick={() => openSettingsTab('/settings/profile')}>
              {t('dialogist.provider.configure_in_profile')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
