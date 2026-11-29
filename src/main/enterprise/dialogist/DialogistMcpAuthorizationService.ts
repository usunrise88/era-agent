import { application } from '@application'
import { mcpServerService } from '@data/services/McpServerService'
import { loggerService } from '@logger'
import { hasStoredOAuthTokens, oauthServerUrlHash } from '@main/ai/mcp/oauth/storage'
import { resolveBuiltinExternalMcpServer } from '@main/ai/mcp/servers/factory'
import { BaseService, Conditional, DependsOn, Injectable, Phase, ServicePhase, when } from '@main/core/lifecycle'
import { WindowType } from '@main/core/window/types'
import { DIALOGIST_MCP_DEFAULT_URL } from '@shared/data/presets/dialogist'
import { getActiveBrand } from '@shared/utils/brand'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

const logger = loggerService.withContext('DialogistMcpAuthorizationService')

export interface DialogistMcpAuthorizationServiceDeps {
  /** Overridable in tests so the "already authorized" probe never touches real OAuth storage. */
  hasTokens?: (serverUrlHash: string, configDir: string) => Promise<boolean>
}

/**
 * Kicks off MCP OAuth for the managed Dialogist server once, right after the first
 * provisioning refresh reports `ready`, so the user does not have to press the
 * authorize button in MCP settings manually.
 *
 * It is deliberately best-effort: a missing/disabled server or a server that already
 * holds OAuth tokens is silently skipped, and an authorization failure is surfaced as a
 * toast (via the main window) instead of breaking onboarding or sign-in.
 */
@Injectable('DialogistMcpAuthorizationService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['DialogistAuthService', 'McpCatalogService'])
@Conditional(when(() => getActiveBrand().features.dialogistAuth, 'Dialogist auth feature'))
export class DialogistMcpAuthorizationService extends BaseService {
  private readonly hasTokens: (serverUrlHash: string, configDir: string) => Promise<boolean>

  /** Guard so the sign-in browser is opened at most once per provisioning session. */
  private attempted = false

  constructor(deps: DialogistMcpAuthorizationServiceDeps = {}) {
    super()
    this.hasTokens = deps.hasTokens ?? hasStoredOAuthTokens
  }

  protected onInit(): void {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) return

    // `ready` fires on every state broadcast; a signed-out transition re-arms the guard.
    this.registerDisposable(
      authService.onStateChanged((state) => {
        if (state.phase === 'signed-out') {
          this.attempted = false
          return
        }
        if (state.phase === 'signed-in' && state.provisioningStatus === 'ready') {
          void this.autoStartIfNeeded().catch((error) => {
            logger.warn('Failed to auto-start Dialogist MCP authorization', error as Error)
          })
        }
      })
    )
  }

  /** Trigger OAuth for the Dialogist MCP server once, if it is present, active and unauthenticated. */
  public async autoStartIfNeeded(): Promise<void> {
    if (this.attempted) return

    const server = mcpServerService.findByIdOrName(BuiltinMcpServerNames.dialogist)
    // Disabled or missing server → silently skip; onboarding is not blocked by this.
    if (!server || !server.isActive) return

    // Resolve the OAuth store by the resolved URL (provisioned, not the preset fallback).
    const resolved = resolveBuiltinExternalMcpServer(server)
    const urlHash = oauthServerUrlHash(resolved.baseUrl || DIALOGIST_MCP_DEFAULT_URL)
    if (await this.hasTokens(urlHash, application.getPath('feature.mcp.oauth'))) return

    // Mark attempted before the async trigger so concurrent ready broadcasts cannot double-open.
    this.attempted = true

    try {
      await application.get('McpCatalogService').refreshTools(server.id, this.resolveMainWindowId())
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn('Dialogist MCP auto-authorization failed', error as Error)
      application.get('IpcApiService').broadcastToType(WindowType.Main, 'dialogist.mcp.authorization_failed', {
        message
      })
    }
  }

  /** The main window's id, needed so interactive OAuth is allowed to open the sign-in browser. */
  private resolveMainWindowId(): string | undefined {
    const window = application.get('WindowManager').getWindowsByType(WindowType.Main)[0]
    return window ? application.get('WindowManager').getWindowId(window) : undefined
  }
}
