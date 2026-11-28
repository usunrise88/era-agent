import type { LanguageVarious } from '@shared/data/preference/preferenceTypes'

import { getActiveBrand } from './brand'

export const languageEnglishNameMap: Record<LanguageVarious, string> = {
  'de-DE': 'German',
  'el-GR': 'Greek',
  'en-US': 'English',
  'es-ES': 'Spanish',
  'fr-FR': 'French',
  'it-IT': 'Italian',
  'ja-JP': 'Japanese',
  'ko-KR': 'Korean',
  'pl-PL': 'Polish',
  'pt-PT': 'Portuguese',
  'ro-RO': 'Romanian',
  'ru-RU': 'Russian',
  'th-TH': 'Thai',
  'zh-CN': 'Chinese (Simplified)',
  'cs-CZ': 'Czech',
  'vi-VN': 'Vietnamese',
  'zh-TW': 'Chinese (Traditional)',
  'tr-TR': 'Turkish'
}

/** Native-script display name for each language — mirrors the labels in AppearanceSettings' language picker. */
export const languageNativeNameMap: Record<LanguageVarious, string> = {
  'zh-CN': '中文',
  'zh-TW': '中文（繁体）',
  'cs-CZ': 'Čeština',
  'en-US': 'English',
  'de-DE': 'Deutsch',
  'ja-JP': '日本語',
  'ko-KR': '한국어',
  'ru-RU': 'Русский',
  'el-GR': 'Ελληνικά',
  'es-ES': 'Español',
  'fr-FR': 'Français',
  'pl-PL': 'Polski',
  'pt-PT': 'Português',
  'ro-RO': 'Română',
  'th-TH': 'ภาษาไทย',
  'vi-VN': 'Tiếng Việt',
  'tr-TR': 'Türkçe',
  'it-IT': 'Italiano'
}

export const defaultLanguage = 'en-US'

const SUPPORTED_LANGUAGES = Object.keys(languageEnglishNameMap) as LanguageVarious[]

/**
 * Language the app should start in.
 *
 * A stored preference always wins. Otherwise a brand that pins its language (Era Agent is
 * Russian-first) ignores the OS locale entirely, while a system-following brand (Cherry)
 * matches the OS locale when it is supported.
 */
export function resolveStartupLanguage(
  stored: string | null | undefined,
  systemLanguage: string | null | undefined
): LanguageVarious {
  if (stored && SUPPORTED_LANGUAGES.includes(stored as LanguageVarious)) {
    return stored as LanguageVarious
  }

  const brand = getActiveBrand()
  if (!brand.followSystemLanguage) {
    return brand.defaultLanguage
  }

  if (systemLanguage) {
    const exact = SUPPORTED_LANGUAGES.find((language) => language.toLowerCase() === systemLanguage.toLowerCase())
    if (exact) return exact

    const base = systemLanguage.split('-')[0]?.toLowerCase()
    const byBase = SUPPORTED_LANGUAGES.find((language) => language.toLowerCase().split('-')[0] === base)
    if (byBase) return byBase
  }

  return brand.defaultLanguage
}
