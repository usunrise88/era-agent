import { application } from '@application'
import {
  CherryCloudAmdEntryError,
  CherryCloudLoginUnavailableError,
  CherryCloudPortalOpenError,
  CherryCloudUpgradeRequiredError
} from '@main/services/cherryCloud/CherryCloudService'
import { trackCherryCloudAnalyticsEvent } from '@main/services/cherryCloud/subscriptionAnalytics'
import { cherryCloudErrorCodes } from '@shared/ipc/errors/cherryCloud'
import { IpcError } from '@shared/ipc/errors/IpcError'
import type { cherryCloudRequestSchemas } from '@shared/ipc/schemas/cherryCloud'
import type { IpcHandlersFor } from '@shared/ipc/types'

async function runCloudCommand<T>(command: () => Promise<T>): Promise<T> {
  try {
    return await command()
  } catch (error) {
    if (error instanceof CherryCloudUpgradeRequiredError) {
      throw new IpcError(cherryCloudErrorCodes.UPGRADE_REQUIRED, error.message)
    }
    if (error instanceof CherryCloudLoginUnavailableError) {
      throw new IpcError(cherryCloudErrorCodes.LOGIN_SERVICE_UNAVAILABLE, error.message)
    }
    if (error instanceof CherryCloudPortalOpenError) {
      throw new IpcError(cherryCloudErrorCodes.PORTAL_OPEN_FAILED, error.message)
    }
    if (error instanceof CherryCloudAmdEntryError) {
      throw new IpcError(cherryCloudErrorCodes.AMD_ENTRY_FAILED, error.message)
    }
    throw error
  }
}

function requireCherryCloudService() {
  const service = application.getOptional('CherryCloudService')
  if (!service) {
    throw new IpcError(cherryCloudErrorCodes.LOGIN_SERVICE_UNAVAILABLE, 'Cherry Cloud is disabled for this brand')
  }
  return service
}

export const cherryCloudHandlers: IpcHandlersFor<typeof cherryCloudRequestSchemas> = {
  'cherry_cloud.status.get': async () => {
    const service = application.getOptional('CherryCloudService')
    if (!service) {
      return { scopeId: 'disabled', revision: 0, phase: 'signed-out', accountId: null, displayName: null }
    }
    return service.getStatus()
  },
  'cherry_cloud.account_origin.get': async () => requireCherryCloudService().getAccountOrigin(),
  'cherry_cloud.login.start': async () => runCloudCommand(() => requireCherryCloudService().startLogin()),
  'cherry_cloud.subscription.start': async (input, ctx) =>
    runCloudCommand(() => requireCherryCloudService().startSubscription(input, ctx.senderId)),
  'cherry_cloud.amd_entry.open': async (input, ctx) =>
    runCloudCommand(() => requireCherryCloudService().openAmdEntry(ctx.senderId, input.modelId)),
  'cherry_cloud.login.cancel': async () => requireCherryCloudService().cancelLogin(),
  'cherry_cloud.session.revoke': async () => requireCherryCloudService().revokeCurrentSession(),
  'cherry_cloud.models.sync': async () => requireCherryCloudService().syncEntitledModelsIfStale(),
  'cherry_cloud.account.get': async () => {
    const service = application.getOptional('CherryCloudService')
    if (!service) {
      return {
        status: { scopeId: 'disabled', revision: 0, phase: 'signed-out', accountId: null, displayName: null },
        reason: 'initial',
        account: { freshness: 'unknown', error: null },
        models: { freshness: 'unknown', error: null },
        plans: { freshness: 'unknown', error: null }
      }
    }
    await service.getStatus()
    return service.getAccountReceipt()
  },
  'cherry_cloud.account.refresh': async (input) => requireCherryCloudService().refreshAccount(input),
  'cherry_cloud.account_portal.open': async (input, ctx) =>
    requireCherryCloudService().openAccountPortal(input, ctx.senderId),
  'cherry_cloud.public_plans.get': async () => requireCherryCloudService().getPublicPlans(),
  'cherry_cloud.amd_status.get': async () => requireCherryCloudService().getAmdStatus(),
  'cherry_cloud.analytics.track': async ({ payload, scopeId }) =>
    application.getOptional('CherryCloudService') ? trackCherryCloudAnalyticsEvent(payload, scopeId) : undefined,
  'cherry_cloud.notifications.active.get': async () =>
    application.getOptional('CherryCloudNotificationService')?.isActive() ?? false
}
