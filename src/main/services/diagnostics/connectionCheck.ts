/**
 * What "Check connection" shows and what a report archive records. A check only reads: it applies
 * no provisioning, restarts nothing and sends no request a provider bills for. The one billable
 * request is `trialModel`, run on its own button.
 */
import { app } from 'electron'

import { application } from '@application'
import { mcpServerService } from '@data/services/McpServerService'
import { loggerService } from '@logger'
import { DIALOGIST_DEFAULT_ISSUER_URL, isDialogistProviderId } from '@shared/data/presets/dialogist'
import { parseUniqueModelId, UniqueModelIdSchema } from '@shared/data/types/model'
import type {
  ConnectionCheckItem,
  ConnectionCheckItemId,
  ConnectionCheckResult,
  ModelTrialResult
} from '@shared/ipc/schemas/diagnostics'
import { classifyFailure, type FailureSource } from '@shared/utils/failure'

import { describeDistribution } from './settingsSnapshot'

const logger = loggerService.withContext('ConnectionCheck')

const CHECK_TIMEOUT_MS = 15_000
const TRIAL_TIMEOUT_MS = 30_000

type Outcome = Omit<ConnectionCheckItem, 'id'>

/** The message with its causes: a refresh failure says why only in its cause. */
function describeError(error: unknown): string {
  const messages: string[] = []
  for (let cause = error, depth = 0; cause && depth < 4; depth += 1) {
    const message = cause instanceof Error ? cause.message : String(cause)
    if (message && !messages.includes(message)) messages.push(message)
    cause = cause instanceof Error ? cause.cause : undefined
  }
  return messages.join(': ')
}

function failed(error: unknown, source: FailureSource): Outcome {
  return { status: 'error', state: 'failed', failure: classifyFailure(error, source), error: describeError(error) }
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException('The check timed out', 'TimeoutError')), ms)
  })
  try {
    return await Promise.race([work, expired])
  } finally {
    clearTimeout(timer)
  }
}

const authService = () => application.getOptional('DialogistAuthService')

function signedOutOutcome(): Outcome {
  const expired = authService()?.getState().sessionExpiredError
  return {
    status: 'error',
    state: expired ? 'expired' : 'signed_out',
    failure: 'dialogist_signed_out',
    ...(expired && { error: expired })
  }
}

async function checkDialogist(): Promise<Outcome> {
  const auth = authService()
  const provisioningService = application.getOptional('DialogistProvisioningService')
  if (!auth || !provisioningService) return signedOutOutcome()
  if (auth.getState().phase !== 'signed-in') return signedOutOutcome()

  let provisioning
  try {
    // Refreshes the access token when it is about to expire, as any other request would.
    provisioning = await provisioningService.fetchProvisioning()
  } catch (error) {
    // A rejected refresh token signs out while the request runs.
    return auth.getState().phase === 'signed-in' ? failed(error, 'dialogist') : signedOutOutcome()
  }
  const org = provisioning.profile.active_org
  const values = { org: org?.name ?? '', role: org?.role ?? '', expiresAt: auth.getState().expiresAt ?? 0 }
  if (!org) return { status: 'warning', state: 'no_org', values }
  if (org.status === 'suspended') return { status: 'warning', state: 'suspended', values }
  const refreshFailure = auth.getRefreshFailure()
  if (refreshFailure) {
    return {
      status: 'warning',
      state: 'refresh_failing',
      values,
      failure: classifyFailure(refreshFailure, 'dialogist'),
      error: refreshFailure
    }
  }
  return { status: 'ok', state: 'ok', values }
}

/** The default model, which is what a new Dialogist task uses. */
function defaultModel() {
  const parsed = UniqueModelIdSchema.safeParse(application.get('PreferenceService').get('chat.default_model_id'))
  if (!parsed.success) return null
  const { providerId } = parseUniqueModelId(parsed.data)
  const dialogist = isDialogistProviderId(providerId)
  return { id: parsed.data, dialogist, source: (dialogist ? 'dialogist_model' : 'model') as FailureSource }
}

async function checkModel(): Promise<Outcome> {
  const model = defaultModel()
  if (!model) return { status: 'warning', state: 'no_model' }
  if (model.dialogist) {
    const state = authService()?.getState()
    if (state?.phase !== 'signed-in')
      return { status: 'error', state: 'needs_sign_in', failure: 'dialogist_signed_out' }
    if (state.provisioning && !state.provisioning.ai_gateway.enabled) return { status: 'warning', state: 'no_gateway' }
  }
  try {
    const target = application.get('AiService').prepareModelCheck(model.id)
    const values = { model: target.modelName }
    // Listing models is free; a provider without a list can only be tried with the paid request.
    if (!target.supportsModelListing) return { status: 'off', state: 'not_listable', values }
    const listed = await target.listModels(AbortSignal.timeout(CHECK_TIMEOUT_MS))
    return listed.includes(target.modelId)
      ? { status: 'ok', state: 'ok', values }
      : { status: 'warning', state: 'not_listed', values }
  } catch (error) {
    return failed(error, model.source)
  }
}

async function checkAtlas(): Promise<Outcome> {
  const atlas = application.getOptional('AtlasKnowledgeService')
  const state = authService()?.getState()
  if (!atlas || state?.phase !== 'signed-in') return { status: 'off', state: 'needs_sign_in' }
  if (state.provisioning && !state.provisioning.atlas.enabled) return { status: 'off', state: 'disabled' }
  try {
    const me = await atlas.getMe({ forceRefresh: true })
    const bases = await atlas.listKnowledgeBases({ limit: 1 })
    return { status: 'ok', state: 'ok', values: { bases: bases.total, role: me.role } }
  } catch (error) {
    return failed(error, 'atlas')
  }
}

async function checkMcp(): Promise<Outcome> {
  const runtime = application.get('McpRuntimeService')
  const cache = application.get('CacheService')
  const servers = await Promise.all(
    mcpServerService.list({ isActive: true }).items.map(async ({ id, name }) => {
      const status = cache.getShared(`mcp.status.${id}`)
      // A connection can look alive after the network is gone, so it is asked; nothing is restarted.
      const healthy =
        status?.state === 'connected'
          ? await withTimeout(runtime.checkHealth(id), CHECK_TIMEOUT_MS / 2).catch(() => false)
          : undefined
      const state =
        status?.state === 'connected' && healthy !== false
          ? ('connected' as const)
          : status?.state === 'error' || healthy === false
            ? ('error' as const)
            : ('connecting' as const)
      return {
        id,
        name,
        state,
        toolCount: cache.getShared(`mcp.tools.${id}`)?.length ?? 0,
        retryStopped: Boolean(status?.retryStopped),
        ...(state === 'error' && status?.lastError ? { error: status.lastError } : {})
      }
    })
  )
  if (servers.length === 0) return { status: 'off', state: 'none' }
  const connected = servers.filter((server) => server.state === 'connected')
  const values = {
    connected: connected.length,
    total: servers.length,
    tools: connected.reduce((total, server) => total + server.toolCount, 0)
  }
  if (connected.length === servers.length) return { status: 'ok', state: 'ok', values, servers }
  const stopped = servers.some((server) => server.retryStopped)
  const broken = servers.some((server) => server.state === 'error')
  return {
    status: broken ? 'error' : 'warning',
    state: stopped ? 'stopped' : broken ? 'failing' : 'connecting',
    values,
    ...(broken && { failure: 'mcp' as const }),
    servers
  }
}

async function checkWebSession(): Promise<Outcome> {
  const service = application.getOptional('DialogistWebSessionService')
  const state = authService()?.getState()
  if (!service || state?.phase !== 'signed-in' || !state.provisioning) return { status: 'off', state: 'needs_sign_in' }
  const support = service.getSupport()
  if (support !== 'supported') return { status: 'warning', state: support }
  const failure = service.getHandoffFailure()
  return failure
    ? { status: 'warning', state: 'refused', failure: 'web_session', error: failure.reason }
    : { status: 'ok', state: 'ok' }
}

async function checkProxy(): Promise<Outcome> {
  const network = application.get('NetworkService')
  if (!network.isOnline()) return { status: 'error', state: 'offline', failure: 'offline' }
  const issuer = authService()?.getIssuerUrl() ?? DIALOGIST_DEFAULT_ISSUER_URL
  const gateway = authService()?.getState().provisioning?.ai_gateway.base_url
  // The ID server and the model gateway can be routed differently, e.g. by a bypass rule.
  for (const url of gateway ? [issuer, gateway] : [issuer]) {
    const { effective, mismatch } = await network.effectiveProxy(url)
    // PAC style, `PROXY host:port; DIRECT`; it never carries credentials.
    const proxy = effective.split(';')[0].trim()
    if (mismatch) return { status: 'warning', state: mismatch, values: { proxy } }
    if (proxy && proxy !== 'DIRECT') {
      return { status: 'ok', state: 'proxy', values: { proxy: proxy.replace(/^\S+\s+/, '') } }
    }
  }
  return { status: 'ok', state: 'direct' }
}

async function checkUpdate(): Promise<Outcome> {
  const { buildType, updateChannel } = describeDistribution()
  return { status: 'ok', state: buildType, values: { version: app.getVersion(), channel: updateChannel } }
}

const CHECKS: ReadonlyArray<readonly [ConnectionCheckItemId, () => Promise<Outcome>, FailureSource]> = [
  ['dialogist', checkDialogist, 'dialogist'],
  ['model', checkModel, 'model'],
  ['atlas', checkAtlas, 'atlas'],
  ['mcp', checkMcp, 'mcp'],
  ['web_session', checkWebSession, 'dialogist'],
  ['proxy', checkProxy, 'app'],
  ['update', checkUpdate, 'app']
]

class ConnectionCheckService {
  private lastTrial: ModelTrialResult | null = null

  async check(): Promise<ConnectionCheckResult> {
    const items = await Promise.all(
      CHECKS.map(async ([id, run, source]): Promise<ConnectionCheckItem> => {
        try {
          return { id, ...(await withTimeout(run(), CHECK_TIMEOUT_MS)) }
        } catch (error) {
          logger.warn('A connection check failed', { check: id, error })
          return { id, ...failed(error, source) }
        }
      })
    )
    return { checkedAt: Date.now(), items }
  }

  async trialModel(): Promise<ModelTrialResult> {
    const model = defaultModel()
    let modelName = ''
    const started = Date.now()
    try {
      if (!model) throw new Error('No default model is set')
      const target = application.get('AiService').prepareModelCheck(model.id)
      modelName = target.modelName
      const signal = AbortSignal.timeout(TRIAL_TIMEOUT_MS)
      await withTimeout(target.checkConversation(signal), TRIAL_TIMEOUT_MS)
      this.lastTrial = { checkedAt: started, modelName, latencyMs: Date.now() - started }
    } catch (error) {
      logger.warn('The trial model request failed', error as Error)
      this.lastTrial = {
        checkedAt: started,
        modelName,
        failure: classifyFailure(error, model?.source ?? 'model'),
        error: describeError(error)
      }
    }
    return this.lastTrial
  }

  /** A fresh check for a report, with the last trial request if one was made. */
  async snapshot(): Promise<ConnectionCheckResult & { modelTrial?: ModelTrialResult }> {
    const result = await this.check()
    return this.lastTrial ? { ...result, modelTrial: this.lastTrial } : result
  }
}

export const connectionCheckService = new ConnectionCheckService()
