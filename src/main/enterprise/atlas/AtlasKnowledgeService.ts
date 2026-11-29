import { net, shell } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { BaseService, Conditional, DependsOn, Injectable, Phase, ServicePhase, when } from '@main/core/lifecycle'
import type { DialogistAuthService } from '@main/enterprise/dialogist/DialogistAuthService'
import type {
  AtlasIndexingStatus,
  AtlasJob,
  AtlasKnowledgeBase,
  AtlasKnowledgeBasePage,
  AtlasManualSourceDetail,
  AtlasMe,
  AtlasRetrieveResponse,
  AtlasSourcePage,
  AtlasStatus,
  AtlasUploadItem
} from '@shared/ipc/schemas/atlas'
import { getActiveBrand } from '@shared/utils/brand'

import {
  type AtlasAddUrlPayload,
  AtlasApiClient,
  AtlasApiError,
  type AtlasCreateKnowledgeBasePayload,
  type AtlasFetchLike,
  AtlasKnowledgeBaseUnavailableError,
  type AtlasListKnowledgeBasesParams,
  type AtlasListSourcesParams,
  AtlasNotConfiguredError,
  type AtlasRetrieveParams,
  type AtlasUpdateKnowledgeBasePayload,
  normalizeAtlasBaseUrl
} from './AtlasApiClient'

const logger = loggerService.withContext('AtlasKnowledgeService')

export interface AtlasKnowledgeServiceDeps {
  fetchFn?: AtlasFetchLike
  openExternal?: (url: string) => Promise<void>
}

@Injectable('AtlasKnowledgeService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['DialogistAuthService', 'DialogistProvisioningService'])
@Conditional(when(() => getActiveBrand().features.atlasKnowledge, 'Atlas knowledge feature'))
export class AtlasKnowledgeService extends BaseService {
  private readonly client: AtlasApiClient
  private readonly openExternal: (url: string) => Promise<void>

  private meCache: { orgKey: string; me: AtlasMe } | null = null
  private meInflight: { orgKey: string; promise: Promise<AtlasMe> } | null = null

  constructor(deps: AtlasKnowledgeServiceDeps = {}) {
    super()
    this.openExternal = deps.openExternal ?? ((url) => shell.openExternal(url))
    this.client = new AtlasApiClient({
      getBaseUrl: () => this.resolveBaseUrl(),
      getToken: (options) => this.resolveProductToken(options),
      fetchFn: deps.fetchFn ?? ((input, init) => net.fetch(input as string | Request, init))
    })
  }

  protected onInit(): void {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) return
    this.registerDisposable(
      authService.onSessionChanged(() => {
        this.clearCache()
      })
    )
    this.registerDisposable(
      authService.onStateChanged((state) => {
        const currentOrgKey = this.orgCacheKey(state.activeOrgId, state.provisioning?.atlas.base_url ?? null)
        if (this.meCache && this.meCache.orgKey !== currentOrgKey) {
          this.clearCache()
        }
      })
    )
  }

  protected onStop(): void {
    this.clearCache()
  }

  public clearCache(): void {
    this.meCache = null
    this.meInflight = null
  }

  /**
   * DialogistAuthService is @Conditional, so `get()` rejects it by contract (that is what
   * broke this service at runtime in 0.3.0). Resolve it optionally and fail loudly here.
   */
  private authService(): DialogistAuthService {
    const service = application.getOptional('DialogistAuthService')
    if (!service) {
      throw new Error('Dialogist auth is not available in this build')
    }
    return service
  }

  private orgCacheKey(activeOrgId: string | null, baseUrl: string | null): string {
    return `${activeOrgId ?? ''}::${baseUrl ?? ''}`
  }

  private resolveBaseUrl(): string | null {
    const authService = this.authService()
    const state = authService.getState()
    const atlas = state.provisioning?.atlas
    if (!atlas?.enabled || !atlas.base_url) {
      return null
    }
    return atlas.base_url
  }

  private async resolveProductToken(options?: { forceRefresh?: boolean }): Promise<string> {
    const authService = this.authService()
    return authService.getProductToken('atlas', undefined, options)
  }

  private async ensureProvisioningLoaded(): Promise<void> {
    const authService = this.authService()
    const state = authService.getState()
    if (state.phase !== 'signed-in') {
      return
    }
    if (!state.provisioning && state.provisioningStatus !== 'error') {
      await application.getOptional('DialogistProvisioningService')?.refresh()
    }
  }

  public async getStatus(): Promise<AtlasStatus> {
    const authService = this.authService()
    let state = authService.getState()

    if (state.phase !== 'signed-in') {
      return {
        enabled: false,
        signedIn: false,
        baseUrl: null,
        domainId: null,
        orgName: null,
        limits: null,
        error: null
      }
    }

    if (!state.provisioning && state.provisioningStatus !== 'error') {
      await this.ensureProvisioningLoaded()
      state = authService.getState()
    }

    const activeOrg = state.provisioning?.profile.active_org ?? null
    const atlas = state.provisioning?.atlas ?? null
    if (!atlas?.enabled || !atlas.base_url) {
      return {
        enabled: false,
        signedIn: true,
        baseUrl: atlas?.base_url ?? null,
        domainId: null,
        orgName: activeOrg?.name ?? null,
        limits: null,
        error: state.provisioningError
      }
    }

    try {
      const me = await this.getMe()
      return {
        enabled: true,
        signedIn: true,
        baseUrl: normalizeAtlasBaseUrl(atlas.base_url),
        domainId: me.domain_id,
        orgName: activeOrg?.name ?? null,
        limits: me.limits ?? null,
        error: null
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.warn('Failed to fetch Atlas /me during status check', { error: message })
      return {
        enabled: true,
        signedIn: true,
        baseUrl: normalizeAtlasBaseUrl(atlas.base_url),
        domainId: null,
        orgName: activeOrg?.name ?? null,
        limits: null,
        error: message
      }
    }
  }

  public async getMe(options?: { forceRefresh?: boolean }): Promise<AtlasMe> {
    await this.ensureProvisioningLoaded()
    const authService = this.authService()
    const state = authService.getState()
    const baseUrl = this.resolveBaseUrl()
    if (!baseUrl) {
      throw new AtlasNotConfiguredError()
    }
    const key = this.orgCacheKey(state.activeOrgId, baseUrl)

    if (!options?.forceRefresh && this.meCache?.orgKey === key) {
      return this.meCache.me
    }
    if (!options?.forceRefresh && this.meInflight?.orgKey === key) {
      return this.meInflight.promise
    }

    const promise = this.client
      .getMe()
      .then((me) => {
        this.meCache = { orgKey: key, me }
        return me
      })
      .finally(() => {
        if (this.meInflight?.promise === promise) {
          this.meInflight = null
        }
      })

    this.meInflight = { orgKey: key, promise }
    return promise
  }

  public async listKnowledgeBases(params?: AtlasListKnowledgeBasesParams): Promise<AtlasKnowledgeBasePage> {
    await this.ensureProvisioningLoaded()
    return this.client.listKnowledgeBases(params)
  }

  public async createKnowledgeBase(payload: AtlasCreateKnowledgeBasePayload): Promise<AtlasKnowledgeBase> {
    const me = await this.getMe()
    return this.client.createKnowledgeBase(me.domain_id, payload)
  }

  public async updateKnowledgeBase(
    kbId: string,
    payload: AtlasUpdateKnowledgeBasePayload
  ): Promise<AtlasKnowledgeBase> {
    await this.ensureProvisioningLoaded()
    return this.client.updateKnowledgeBase(kbId, payload)
  }

  public async deleteKnowledgeBase(kbId: string): Promise<void> {
    await this.ensureProvisioningLoaded()
    return this.client.deleteKnowledgeBase(kbId)
  }

  /**
   * Confirm every id names a base this organization can read, or fail with a message that says
   * whose base it is not. Atlas hides another domain's base behind the same 404 as a typo, so
   * this is also what makes "the base is real but belongs elsewhere" actionable.
   */
  public async assertKnowledgeBasesReadable(ids: readonly string[]): Promise<void> {
    const uniqueIds = [...new Set(ids)]
    if (uniqueIds.length === 0) return

    await this.ensureProvisioningLoaded()
    const orgName = this.authService().getState().provisioning?.profile.active_org?.name ?? null

    for (const id of uniqueIds) {
      try {
        await this.client.getKnowledgeBase(id)
      } catch (error) {
        if (error instanceof AtlasApiError && error.status === 404) {
          throw new AtlasKnowledgeBaseUnavailableError(id, orgName)
        }
        // An unreachable Atlas must not block saving a binding the user just picked: only a
        // definitive 404 rejects one.
        logger.warn('Skipped the Atlas knowledge-base visibility check', {
          knowledgeBaseId: id,
          error: error instanceof Error ? error.message : String(error)
        })
        return
      }
    }
  }

  public async getIndexingStatus(kbId: string): Promise<AtlasIndexingStatus> {
    await this.ensureProvisioningLoaded()
    return this.client.getIndexingStatus(kbId)
  }

  public async listSources(kbId: string, filters?: AtlasListSourcesParams): Promise<AtlasSourcePage> {
    await this.ensureProvisioningLoaded()
    return this.client.listSources(kbId, filters)
  }

  public async uploadFileSources(kbId: string, filePaths: readonly string[]): Promise<AtlasUploadItem[]> {
    const me = await this.getMe()
    return this.client.uploadFileSource(kbId, filePaths, me.limits)
  }

  public async addUrlSource(kbId: string, payload: AtlasAddUrlPayload): Promise<AtlasUploadItem> {
    await this.ensureProvisioningLoaded()
    return this.client.addUrlSource(kbId, payload)
  }

  public async addTextSource(kbId: string, title: string, text: string): Promise<AtlasUploadItem> {
    await this.ensureProvisioningLoaded()
    return this.client.addTextSource(kbId, title, text)
  }

  public async getTextSource(kbId: string, sourceId: string): Promise<AtlasManualSourceDetail> {
    await this.ensureProvisioningLoaded()
    return this.client.getManualSource(kbId, sourceId)
  }

  public async updateTextSource(
    kbId: string,
    sourceId: string,
    patch: { title?: string; text?: string }
  ): Promise<AtlasManualSourceDetail> {
    await this.ensureProvisioningLoaded()
    return this.client.updateManualSource(kbId, sourceId, patch)
  }

  public async deleteSource(kbId: string, sourceId: string): Promise<void> {
    await this.ensureProvisioningLoaded()
    return this.client.deleteSource(kbId, sourceId)
  }

  public async reindexSource(kbId: string, sourceId: string): Promise<AtlasJob> {
    await this.ensureProvisioningLoaded()
    return this.client.reindexSource(kbId, sourceId)
  }

  public async retrieve(params: AtlasRetrieveParams): Promise<AtlasRetrieveResponse> {
    await this.ensureProvisioningLoaded()
    return this.client.retrieve(params)
  }

  public async openWebUi(kbId?: string): Promise<void> {
    await this.ensureProvisioningLoaded()
    const rawBase = this.resolveBaseUrl()
    if (!rawBase) {
      throw new AtlasNotConfiguredError()
    }
    const baseUrl = normalizeAtlasBaseUrl(rawBase)
    const targetUrl = kbId ? `${baseUrl}/knowledge-bases/${encodeURIComponent(kbId)}` : baseUrl
    await this.openExternal(targetUrl)
  }
}
