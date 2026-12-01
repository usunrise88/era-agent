import { AlertTriangle, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@cherrystudio/ui'
import { useCommandRuntime } from '@renderer/hooks/command'
import { isManagedCherryAiProviderId, isManagedCherryCloudModel } from '@shared/data/presets/cherryai'
import { isDialogistProviderId } from '@shared/data/presets/dialogist'
import type { Model } from '@shared/data/types/model'
import { getActiveBrand } from '@shared/utils/brand'

import { useDialogistAuth } from './useDialogistAuth'

export interface DialogistAuthNoticeProps {
  model?: Model
  isModelMissing?: boolean
}

export function DialogistAuthNotice({ model, isModelMissing = false }: DialogistAuthNoticeProps) {
  const { t } = useTranslation()
  const commandRuntime = useCommandRuntime()
  const enabled = getActiveBrand().features.dialogistAuth
  const { state, isLoading, isAuthorizing, pendingAction, login, cancelLogin } = useDialogistAuth(enabled)

  if (!enabled || isLoading || !state) {
    return null
  }

  const isDialogistModel = Boolean(model && isDialogistProviderId(model.providerId))
  const isLegacyCherryModel = Boolean(
    model && (isManagedCherryAiProviderId(model.providerId) || isManagedCherryCloudModel(model.providerId))
  )

  if (state.phase === 'signed-in') {
    const activeOrg = state.provisioning?.profile.active_org
    if (isDialogistModel && activeOrg?.status === 'suspended') {
      return (
        <div
          role="status"
          data-ui="chat.composer.dialogist-auth-notice"
          className="relative mx-2 mb-1.5 flex items-center gap-2 border-[0.5px] border-warning-border bg-warning-subtle p-1.5 pl-3 text-warning-subtle-foreground backdrop-blur"
          style={{ borderRadius: 16 }}>
          <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden />
          <div className="min-w-0 flex-1 truncate text-xs">
            {activeOrg.suspend_reason
              ? t('dialogist.chat.org_suspended_reason', { reason: activeOrg.suspend_reason })
              : t('dialogist.chat.org_suspended')}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => commandRuntime.execute('chat.model.select')}>
            {t('chat.input.quota_notice.switch_model')}
          </Button>
        </div>
      )
    }
    return null
  }

  // Show the Dialogist sign-in banner when signed out and no independent third-party model is active
  // (or when a Dialogist / legacy CherryAI default model is selected).
  const shouldShowSignIn = !model || isModelMissing || isDialogistModel || isLegacyCherryModel
  if (!shouldShowSignIn) {
    return null
  }

  return (
    <div
      role="status"
      data-ui="chat.composer.dialogist-auth-notice"
      className="relative mx-2 mb-1.5 flex items-center gap-2 border-[0.5px] border-border p-1.5 pl-3 backdrop-blur"
      style={{ borderRadius: 16, backgroundColor: 'color-mix(in srgb, var(--background) 88%, transparent)' }}>
      <Lock className="size-3.5 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0 flex-1 truncate text-xs text-foreground">
        {t(state.sessionExpiredError ? 'failure.dialogist_signed_out.expired' : 'dialogist.chat.sign_in_required')}
      </div>
      {isAuthorizing ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pendingAction === 'cancel'}
          onClick={() => void cancelLogin()}>
          {t('common.cancel')}
        </Button>
      ) : null}
      <Button type="button" size="sm" loading={isAuthorizing} onClick={() => void login()}>
        {t(isAuthorizing ? 'dialogist.auth.signing_in' : 'dialogist.auth.sign_in_short')}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => commandRuntime.execute('chat.model.select')}>
        {t('chat.input.quota_notice.switch_model')}
      </Button>
    </div>
  )
}
