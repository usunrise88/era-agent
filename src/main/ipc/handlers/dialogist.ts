import { application } from '@application'
import { dialogistEntityService } from '@main/enterprise/dialogist/DialogistEntityService'
import { DIALOGIST_DEFAULT_ISSUER_URL } from '@shared/data/presets/dialogist'
import { IpcError, IpcErrorCode } from '@shared/ipc/errors/IpcError'
import type { dialogistRequestSchemas } from '@shared/ipc/schemas/dialogist'
import type { DialogistAuthState } from '@shared/ipc/schemas/dialogist'
import type { IpcHandlersFor } from '@shared/ipc/types'

function signedOutFallbackState(): DialogistAuthState {
  return {
    phase: 'signed-out',
    issuerUrl: DIALOGIST_DEFAULT_ISSUER_URL,
    activeOrgId: null,
    expiresAt: null,
    provisioningStatus: 'idle',
    provisioningError: null,
    lastSyncedAt: null,
    provisioning: null
  }
}

export const dialogistHandlers: IpcHandlersFor<typeof dialogistRequestSchemas> = {
  'dialogist.auth.get_state': async () => {
    const authService = application.getOptional('DialogistAuthService')
    return authService ? authService.getState() : signedOutFallbackState()
  },
  'dialogist.auth.login': async (input) => {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) {
      throw new IpcError(IpcErrorCode.INTERNAL, 'Dialogist authentication is disabled for this brand')
    }
    return authService.login(input)
  },
  'dialogist.auth.cancel_login': async () => {
    const authService = application.getOptional('DialogistAuthService')
    return authService ? authService.cancelLogin() : signedOutFallbackState()
  },
  'dialogist.auth.logout': async () => {
    const authService = application.getOptional('DialogistAuthService')
    return authService ? authService.logout() : signedOutFallbackState()
  },
  'dialogist.auth.set_issuer': async (input) => {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) {
      throw new IpcError(IpcErrorCode.INTERNAL, 'Dialogist authentication is disabled for this brand')
    }
    return authService.setIssuer(input.issuerUrl)
  },
  'dialogist.auth.switch_org': async (input) => {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) {
      throw new IpcError(IpcErrorCode.INTERNAL, 'Dialogist authentication is disabled for this brand')
    }
    return authService.switchOrg(input.orgId)
  },
  'dialogist.entities.list': async ({ type }) => dialogistEntityService.list(type),
  'dialogist.starters.list': async ({ agentId }) => dialogistEntityService.listStarters(agentId),
  'dialogist.product.open': async ({ webviewId, url }, { senderId }) => {
    await application.getOptional('DialogistWebSessionService')?.openInGuest(webviewId, url, senderId)
  },
  'dialogist.provisioning.refresh': async () => {
    const provisioningService = application.getOptional('DialogistProvisioningService')
    if (!provisioningService) {
      return application.getOptional('DialogistAuthService')?.getState() ?? signedOutFallbackState()
    }
    return provisioningService.refresh()
  }
}
