import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'

import { useInvalidateCache } from '@data/hooks/useDataApi'
import { loginFailureKind, showFailureToast } from '@renderer/components/failure/failureActions'
import { ipcApi, useIpcOn } from '@renderer/ipc'
import type { DialogistAuthState, DialogistLoginResult } from '@shared/ipc/schemas/dialogist'
import { getActiveBrand } from '@shared/utils/brand'

export const DIALOGIST_AUTH_STATE_KEY = 'dialogist/auth-state'

export type DialogistPendingAction = 'login' | 'cancel' | 'logout' | 'set_issuer' | 'switch_org' | 'refresh' | null

export function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || 'U').trim()
  const parts = source.split(/[\s@._-]+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
  }
  return source.slice(0, 2).toUpperCase()
}

/** The sign-in state for readers: no event subscription, and no request while disabled. */
export function useDialogistAuthState(enabled: boolean) {
  return useSWR<DialogistAuthState>(
    enabled ? DIALOGIST_AUTH_STATE_KEY : null,
    () => ipcApi.request('dialogist.auth.get_state'),
    {
      shouldRetryOnError: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false
    }
  )
}

export function useDialogistAuth(enabled = getActiveBrand().features.dialogistAuth) {
  const { t } = useTranslation()
  const invalidateCache = useInvalidateCache()
  const [pendingAction, setPendingAction] = useState<DialogistPendingAction>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const { data: state, error, isLoading, mutate } = useDialogistAuthState(enabled)

  const invalidateProvisionedCaches = useCallback(() => {
    void invalidateCache(['/providers', '/models', '/assistants'])
  }, [invalidateCache])

  const applyState = useCallback(
    (nextState: DialogistAuthState) => {
      void mutate(nextState, { revalidate: false })
      if (nextState.provisioningStatus === 'ready' || nextState.phase === 'signed-out') {
        invalidateProvisionedCaches()
      }
    },
    [invalidateProvisionedCaches, mutate]
  )

  useIpcOn('dialogist.auth.state_changed', (nextState) => {
    if (enabled) {
      applyState(nextState)
    }
  })

  const login = useCallback(
    async (options?: { issuerUrl?: string; orgHint?: string }): Promise<DialogistLoginResult | null> => {
      setActionError(null)
      setPendingAction('login')
      try {
        const result = await ipcApi.request('dialogist.auth.login', options)
        applyState(result.state)
        if (result.outcome === 'failed') {
          const message = result.error || t('dialogist.auth.sign_in_failed')
          setActionError(message)
          showFailureToast(message, { kind: loginFailureKind(message) })
        } else if (result.outcome === 'signed-in') {
          invalidateProvisionedCaches()
        }
        return result
      } catch (err) {
        const message = err instanceof Error ? err.message : t('dialogist.auth.sign_in_failed')
        setActionError(message)
        showFailureToast(message, { kind: loginFailureKind(message) })
        return null
      } finally {
        setPendingAction((prev) => (prev === 'login' ? null : prev))
      }
    },
    [applyState, invalidateProvisionedCaches, t]
  )

  const cancelLogin = useCallback(async () => {
    setActionError(null)
    setPendingAction('cancel')
    try {
      const next = await ipcApi.request('dialogist.auth.cancel_login')
      applyState(next)
    } catch (err) {
      const message = err instanceof Error ? err.message : t('common.error')
      setActionError(message)
    } finally {
      setPendingAction((prev) => (prev === 'cancel' ? null : prev))
    }
  }, [applyState, t])

  const logout = useCallback(async () => {
    setActionError(null)
    setPendingAction('logout')
    try {
      const next = await ipcApi.request('dialogist.auth.logout')
      applyState(next)
      invalidateProvisionedCaches()
    } catch (err) {
      const message = err instanceof Error ? err.message : t('dialogist.auth.logout_failed')
      setActionError(message)
      showFailureToast(err, { source: 'dialogist', operation: t('dialogist.auth.logout_failed') })
    } finally {
      setPendingAction((prev) => (prev === 'logout' ? null : prev))
    }
  }, [applyState, invalidateProvisionedCaches, t])

  const setIssuer = useCallback(
    async (issuerUrl: string): Promise<DialogistAuthState | null> => {
      setActionError(null)
      setPendingAction('set_issuer')
      try {
        const next = await ipcApi.request('dialogist.auth.set_issuer', { issuerUrl })
        applyState(next)
        return next
      } catch (err) {
        const message = err instanceof Error ? err.message : t('dialogist.auth.invalid_issuer')
        setActionError(message)
        showFailureToast(err, { source: 'dialogist', operation: t('dialogist.auth.invalid_issuer') })
        return null
      } finally {
        setPendingAction((prev) => (prev === 'set_issuer' ? null : prev))
      }
    },
    [applyState, t]
  )

  const switchOrg = useCallback(
    async (orgId: string) => {
      setActionError(null)
      setPendingAction('switch_org')
      try {
        const next = await ipcApi.request('dialogist.auth.switch_org', { orgId })
        applyState(next)
        invalidateProvisionedCaches()
      } catch (err) {
        const message = err instanceof Error ? err.message : t('dialogist.auth.switch_org_failed')
        setActionError(message)
        showFailureToast(err, { source: 'dialogist', operation: t('dialogist.auth.switch_org_failed') })
      } finally {
        setPendingAction((prev) => (prev === 'switch_org' ? null : prev))
      }
    },
    [applyState, invalidateProvisionedCaches, t]
  )

  const refreshProvisioning = useCallback(async () => {
    setActionError(null)
    setPendingAction('refresh')
    try {
      const next = await ipcApi.request('dialogist.provisioning.refresh')
      applyState(next)
      invalidateProvisionedCaches()
    } catch (err) {
      const message = err instanceof Error ? err.message : t('dialogist.provisioning.refresh_failed')
      setActionError(message)
      showFailureToast(err, { source: 'dialogist', operation: t('dialogist.provisioning.refresh_failed') })
    } finally {
      setPendingAction((prev) => (prev === 'refresh' ? null : prev))
    }
  }, [applyState, invalidateProvisionedCaches, t])

  return {
    state: state ?? null,
    error,
    isLoading,
    pendingAction,
    actionError,
    isAuthorizing: state?.phase === 'authorizing' || pendingAction === 'login',
    login,
    cancelLogin,
    logout,
    setIssuer,
    switchOrg,
    refreshProvisioning
  }
}
