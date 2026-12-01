import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  applyBrandMacros,
  BRAND_PROFILES,
  DEFAULT_BRAND_ID,
  getActiveBrand,
  getBrandAssistantName,
  LEGACY_DEFAULT_PRIMARY_COLOR,
  resolveBrandId,
  resolveBrandPrimaryColor
} from '../brand'

describe('brand config', () => {
  it('defaults to the Era Agent brand profile', () => {
    expect(DEFAULT_BRAND_ID).toBe('era')
    expect(getActiveBrand()).toEqual(BRAND_PROFILES.era)
    expect(BRAND_PROFILES.era.name).toBe('Era Agent')
    expect(BRAND_PROFILES.era.productName).toBe('Era Agent')
    expect(BRAND_PROFILES.era.shortName).toBe('Era')
    expect(BRAND_PROFILES.era.mcpClientName).toBe('era-agent')
    expect(BRAND_PROFILES.era.userAgentToken).toBe('EraAgent')
    expect(BRAND_PROFILES.era.assistantName).toBe('Era Assistant')
    expect(BRAND_PROFILES.era.appId).toBe('ru.era-platform.agent')
    expect(BRAND_PROFILES.era.protocolScheme).toBe('era-agent')
    expect(BRAND_PROFILES.era.primaryColor).toBe('#E6372D')
    expect(BRAND_PROFILES.era.docsUrl).toBe('https://wiki.era-platform.ru/')
    expect(BRAND_PROFILES.era.websiteUrl).toBe('https://era-platform.ru/')
    expect(BRAND_PROFILES.era.enterpriseUrl).toBe('https://era-platform.ru/')
    expect(BRAND_PROFILES.era.repositoryUrl).toBe('https://github.com/usunrise88/era-agent')
    expect(BRAND_PROFILES.era.repoUrl).toBe('https://github.com/usunrise88/era-agent')
    expect(BRAND_PROFILES.era.releasesUrl).toBe('https://github.com/usunrise88/era-agent/releases')
    expect(BRAND_PROFILES.era.issuesUrl).toBe('https://github.com/usunrise88/era-agent/issues')
    expect(BRAND_PROFILES.era.features).toEqual({
      imageGeneration: false,
      cherryCloud: false,
      cherryServices: false,
      dialogistAuth: true,
      atlasKnowledge: true,
      translation: false,
      codeTools: false,
      chatWorkspace: false
    })
    expect(BRAND_PROFILES.cherry.features).toEqual({
      imageGeneration: true,
      cherryCloud: true,
      cherryServices: true,
      dialogistAuth: false,
      atlasKnowledge: false,
      translation: true,
      codeTools: true,
      chatWorkspace: true
    })
    expect(BRAND_PROFILES.cherry.mcpClientName).toBe('Cherry Studio')
  })

  it('resolves localized assistant names and expands brand macros', () => {
    expect(getBrandAssistantName('ru-RU', BRAND_PROFILES.era)).toBe('Era Ассистент')
    expect(getBrandAssistantName('en-US', BRAND_PROFILES.era)).toBe('Era Assistant')
    expect(getBrandAssistantName('zh-CN', BRAND_PROFILES.cherry)).toBe('Cherry 助手')

    expect(
      applyBrandMacros(
        'Welcome to {{brandName}} ({{brandMcpClientName}}). Ask {{brandAssistantName}} at {{brandDocsUrl}}.',
        BRAND_PROFILES.era,
        'ru-RU'
      )
    ).toBe('Welcome to Era Agent (era-agent). Ask Era Ассистент at https://wiki.era-platform.ru/.')
  })

  it('does not hardcode Cherry Studio in builtin agent prompts or system prompt templates', () => {
    const filesToCheck = [
      'resources/builtin-agents/cherry-assistant/agent.json',
      'resources/builtin-agents/cherry-assistant/USER.md',
      'resources/builtin-agents/cherry-assistant/memory/FACT.md',
      'resources/builtin-agents/cherry-support/agent.json',
      'resources/builtin-agents/cherry-support/USER.md',
      'resources/builtin-agents/cherry-support/memory/FACT.md',
      'resources/builtin-agents/cherry-doctor/agent.json',
      'src/main/ai/agents/prompt/buildAgentPrompt.ts',
      'src/main/ai/runtime/aiSdk/prompts/citations.ts',
      'src/renderer/utils/errorDiagnosis.ts',
      'src/renderer/utils/resourceCatalog/autoConfigure.ts'
    ]
    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
      expect(content, `${relPath} should not hardcode Cherry Studio`).not.toContain('Cherry Studio')
    }
  })

  it('resolves brand from APP_BRAND or CHERRY_EDITION', () => {
    expect(resolveBrandId(undefined, undefined)).toBe('era')
    expect(resolveBrandId('cherry', undefined)).toBe('cherry')
    expect(resolveBrandId(undefined, 'era')).toBe('era')
    expect(resolveBrandId(undefined, 'global')).toBe('era')
    expect(() => resolveBrandId('unknown', undefined)).toThrow('Unsupported application brand: unknown')
  })

  it('maps untouched legacy default primary color to Era primary color while preserving custom user picks', () => {
    expect(resolveBrandPrimaryColor(LEGACY_DEFAULT_PRIMARY_COLOR, BRAND_PROFILES.era)).toBe('#E6372D')
    expect(resolveBrandPrimaryColor('#23397B', BRAND_PROFILES.era)).toBe('#23397B')
    expect(resolveBrandPrimaryColor(undefined, BRAND_PROFILES.era)).toBe('#E6372D')
    expect(resolveBrandPrimaryColor(LEGACY_DEFAULT_PRIMARY_COLOR, BRAND_PROFILES.cherry)).toBe(
      LEGACY_DEFAULT_PRIMARY_COLOR
    )
  })
})
