import { describe, expect, it, vi } from 'vitest'

const brand = vi.hoisted(() => ({ defaultLanguage: 'ru-RU' as 'ru-RU' | 'en-US', followSystemLanguage: false }))

vi.mock('@shared/utils/brand', () => ({
  getActiveBrand: () => brand
}))

import { resolveStartupLanguage } from '../languages'

function useBrand(defaultLanguage: 'ru-RU' | 'en-US', followSystemLanguage: boolean) {
  brand.defaultLanguage = defaultLanguage
  brand.followSystemLanguage = followSystemLanguage
}

describe('resolveStartupLanguage', () => {
  it('keeps a stored preference even when the brand pins its own language', () => {
    useBrand('ru-RU', false)
    expect(resolveStartupLanguage('en-US', 'ru-RU')).toBe('en-US')
  })

  it('ignores an unsupported stored value', () => {
    useBrand('ru-RU', false)
    expect(resolveStartupLanguage('xx-XX', 'en-US')).toBe('ru-RU')
  })

  it('uses the brand default instead of the OS locale when the brand does not follow the system', () => {
    useBrand('ru-RU', false)
    expect(resolveStartupLanguage(null, 'en-US')).toBe('ru-RU')
  })

  it('follows an exact OS locale when the brand follows the system', () => {
    useBrand('en-US', true)
    expect(resolveStartupLanguage(null, 'ja-JP')).toBe('ja-JP')
  })

  it('matches the OS locale by language code when the region is unknown', () => {
    useBrand('en-US', true)
    expect(resolveStartupLanguage(null, 'de-AT')).toBe('de-DE')
  })

  it('falls back to the brand default when the OS locale is unsupported', () => {
    useBrand('en-US', true)
    expect(resolveStartupLanguage(null, 'eo')).toBe('en-US')
  })

  it('falls back to the brand default when the OS locale is unavailable', () => {
    useBrand('ru-RU', true)
    expect(resolveStartupLanguage(undefined, undefined)).toBe('ru-RU')
  })
})
