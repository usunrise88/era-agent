import { useTranslation } from 'react-i18next'

import { useIpcOn } from '@renderer/ipc'
import { toast } from '@renderer/services/toast'

/**
 * Surface a failed automatic Dialogist MCP authorization as a toast.
 *
 * The auto-authorization runs in the main process right after provisioning becomes
 * ready; on failure it broadcasts `dialogist.mcp.authorization_failed` to the main
 * window only (`broadcastToType(WindowType.Main)`), mirroring `useTopicNamingErrorNotification`.
 * The toast is informational — onboarding keeps running and the user can connect the
 * server manually from Settings → MCP.
 */
export function useDialogistMcpAuthorizationNotification(): void {
  const { t } = useTranslation()

  useIpcOn('dialogist.mcp.authorization_failed', ({ message }) => {
    toast.error({ title: t('dialogist.mcp.authorization_failed'), description: message })
  })
}
