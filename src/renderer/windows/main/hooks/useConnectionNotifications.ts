import { useTranslation } from 'react-i18next'

import { openConnectionCheck, showFailureToast, toastLink } from '@renderer/components/failure/failureActions'
import { ipcApi, useIpcOn } from '@renderer/ipc'
import { toast } from '@renderer/services/toast'
import { getMcpServerDisplayName } from '@shared/utils/mcp'

const MCP_STOPPED_TOAST_MS = 60_000

/** Says what would otherwise fail silently: a server given up on, a product opened signed out. */
export function useConnectionNotifications(): void {
  const { t } = useTranslation()

  useIpcOn('mcp.server.retries_stopped', ({ serverId, name }) => {
    toast.warning({
      key: `mcp-stopped:${serverId}`,
      title: t('failure.mcp.title'),
      description: toastLink(
        t('failure.mcp.stopped', { name: getMcpServerDisplayName(name) }),
        t('connection_check.action.open'),
        () => void openConnectionCheck()
      ),
      timeout: MCP_STOPPED_TOAST_MS,
      action: {
        label: t('connection_check.action.reconnect'),
        onClick: () =>
          ipcApi.request('mcp.server.restart', { serverId }).catch((error) => {
            showFailureToast(error, { source: 'mcp', operation: t('connection_check.action.reconnect_failed') })
          })
      }
    })
  })

  useIpcOn('dialogist.web_session.failed', ({ reason }) => {
    showFailureToast(reason, { kind: 'web_session' })
  })
}
