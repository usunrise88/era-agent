/**
 * Era sends nothing to Cherry Studio or to its analytics. Every case starts from an upgraded install
 * that had consented, so a merge from upstream that drops a gate fails here.
 */
import path from 'node:path'

import { addIntegration, init } from '@sentry/electron/main'
import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import { net } from 'electron'
import { PostHog } from 'posthog-node'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { AnalyticsClient } from '@cherrystudio/analytics-client'
import { loadBuiltinAgentDefinition } from '@main/ai/agents/builtin/builtinAgentDefinition'
import { getMarketplaceSkill, listMarketplaceSkills } from '@main/ai/skills/cherrySkillMarketplace'
import { BaseService } from '@main/core/lifecycle'
import { createConditionContext } from '@main/core/lifecycle/conditions'
import { getConditions } from '@main/core/lifecycle/decorators'
import { getAndroidDownloadUrl } from '@main/utils/mobileAppDownload'
import { isDataCollectionConsented } from '@main/utils/privacyConsent'
import type { AbsoluteFilePath } from '@shared/types/file'
import { BRAND_PROFILES } from '@shared/utils/brand'
import { LATEST_PRIVACY_POLICY_VERSION } from '@shared/utils/constants'

import { AnalyticsService } from '../AnalyticsService'
import { CherryDiagnosticUploadClient } from '../diagnostics/CherryDiagnosticUploadClient'
import { ErrorReportingService } from '../errorReporting/ErrorReportingService'
import { initSentry } from '../errorReporting/sentry'
import { builtinEndpoints } from '../network/endpoints'
import { OfficialAnnouncementService } from '../OfficialAnnouncementService'
import { ProviderRegistryUpdaterService } from '../ProviderRegistryUpdaterService'

vi.mock('@cherrystudio/analytics-client', () => ({
  AnalyticsClient: vi.fn(function () {
    return { trackAppLaunch: vi.fn(), trackTokenUsage: vi.fn(), destroy: vi.fn(), getQueueSize: vi.fn() }
  })
}))
vi.mock('@main/utils/appEdition', () => ({ getAppEdition: () => 'global' }))
vi.mock('@main/utils/systemInfo', () => ({
  getClientId: () => 'invented-client-id',
  generateUserAgent: () => 'invented-agent'
}))
vi.mock('posthog-node', () => ({
  PostHog: vi.fn(function () {
    return { capture: vi.fn(), shutdown: vi.fn() }
  })
}))
vi.mock('@sentry/electron/main', () => ({
  init: vi.fn(),
  addIntegration: vi.fn(),
  sentryMinidumpIntegration: vi.fn()
}))
vi.mock('../RegionService', () => ({ regionService: { getCountry: vi.fn(async () => 'RU') } }))

const CHERRY_DESTINATION = /cherry-ai\.com|cherryai\.com|cherryin\.|posthog\.com|sentry\.io|CherryHQ/

describe('Era Cherry services', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('__APP_BRAND__', 'era')
    vi.stubEnv('DEV', false)
    vi.stubEnv('MAIN_VITE_POSTHOG_KEY', 'phc_invented')
    BaseService.resetInstances()
    MockMainPreferenceServiceUtils.setPreferenceValue('app.privacy.data_collection.enabled', true)
    MockMainPreferenceServiceUtils.setPreferenceValue('app.privacy.policy_version', LATEST_PRIVACY_POLICY_VERSION)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('is switched off in the brand profile', () => {
    expect(BRAND_PROFILES.era.features.cherryServices).toBe(false)
    expect(isDataCollectionConsented(true, LATEST_PRIVACY_POLICY_VERSION)).toBe(false)
  })

  // Control: the same install does start analytics where Cherry's services exist.
  it('would start analytics from this state in a Cherry Studio build', async () => {
    vi.stubGlobal('__APP_BRAND__', 'cherry')

    const service = new AnalyticsService()
    await service._doInit()

    expect(AnalyticsClient).toHaveBeenCalled()
    expect(PostHog).toHaveBeenCalled()
  })

  it('creates no analytics client for an install that had consented', async () => {
    const service = new AnalyticsService()
    await service._doInit()

    service.trackTokenUsage({ provider: 'invented', model: 'invented', input_tokens: 5, output_tokens: 7 })
    service.trackEvent('invented_event', {})
    await service.trackAppUpdate()

    expect(service.isActivated).toBe(false)
    expect(AnalyticsClient).not.toHaveBeenCalled()
    expect(PostHog).not.toHaveBeenCalled()
  })

  it('never starts crash reporting', async () => {
    initSentry()
    const reporting = new ErrorReportingService()
    await reporting._doInit()

    expect(reporting.enabled).toBe(false)
    expect(init).not.toHaveBeenCalled()
    expect(addIntegration).not.toHaveBeenCalled()
  })

  it.each([OfficialAnnouncementService, ProviderRegistryUpdaterService])('does not run %o', (service) => {
    const conditions = getConditions(service) ?? []

    expect(conditions.some((condition) => !condition.matches(createConditionContext()))).toBe(true)
  })

  it('asks for no skill from the Cherry marketplace and no Cherry mobile app', async () => {
    await expect(listMarketplaceSkills({ offset: 0, limit: 20 })).rejects.toThrow()
    await expect(getMarketplaceSkill('invented-skill')).rejects.toThrow()
    await expect(getAndroidDownloadUrl('US')).rejects.toThrow()
    expect(net.fetch).not.toHaveBeenCalled()
  })

  it('refuses to upload a report or ask about one', async () => {
    const client = new CherryDiagnosticUploadClient()

    await expect(
      client.upload({ description: 'invented', fileName: 'a.zip', filePath: '/tmp/a.zip' as AbsoluteFilePath })
    ).rejects.toThrow()
    await expect(client.fetchStatus('invented-report')).rejects.toThrow()
    expect(net.fetch).not.toHaveBeenCalled()
  })

  it('probes no Cherry host in the network doctor', async () => {
    const urls = (await builtinEndpoints()).map(({ url }) => url)

    expect(urls.length).toBeGreaterThan(0)
    expect(urls.filter((url) => CHERRY_DESTINATION.test(url) && !url.includes('usunrise88'))).toEqual([])
  })

  it("gives no built-in agent the skill that files into Cherry Studio's tracker", () => {
    vi.mocked(application.getPath).mockReturnValue(path.join(process.cwd(), 'resources', 'builtin-agents'))
    for (const role of ['assistant', 'support']) {
      const skills = loadBuiltinAgentDefinition(role)?.skills
      expect(skills).toContain('cherry-studio-feedback')
      expect(skills).not.toContain('issue-reporter')
    }
  })
})
