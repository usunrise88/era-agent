import { describe, expect, it } from 'vitest'

import {
  BRAND_PROFILES,
  DEFAULT_BRAND_ID,
  getActiveBrand,
  LEGACY_DEFAULT_PRIMARY_COLOR,
  resolveBrandId,
  resolveBrandPrimaryColor
} from '../brand'

describe('brand config', () => {
  it('defaults to the Era Agent brand profile', () => {
    expect(DEFAULT_BRAND_ID).toBe('era')
    expect(getActiveBrand()).toEqual(BRAND_PROFILES.era)
    expect(BRAND_PROFILES.era.productName).toBe('Era Agent')
    expect(BRAND_PROFILES.era.appId).toBe('ru.era-platform.agent')
    expect(BRAND_PROFILES.era.protocolScheme).toBe('era-agent')
    expect(BRAND_PROFILES.era.primaryColor).toBe('#E6372D')
    expect(BRAND_PROFILES.era.docsUrl).toBe('https://wiki.era-platform.ru/')
    expect(BRAND_PROFILES.era.websiteUrl).toBe('https://era-platform.ru/')
    expect(BRAND_PROFILES.era.enterpriseUrl).toBe('https://era-platform.ru/')
    expect(BRAND_PROFILES.era.repositoryUrl).toBe('https://github.com/usunrise88/era-agent')
    expect(BRAND_PROFILES.era.releasesUrl).toBe('https://github.com/usunrise88/era-agent/releases')
    expect(BRAND_PROFILES.era.issuesUrl).toBe('https://github.com/usunrise88/era-agent/issues')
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
