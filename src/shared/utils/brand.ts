export const BRAND_IDS = ['era', 'cherry'] as const

export type BrandId = (typeof BRAND_IDS)[number]

/**
 * Default brand for this fork. Add future brands (e.g. 'incoplax') to BRAND_IDS
 * and BRAND_PROFILES without changing upstream Cherry Studio modules.
 */
export const DEFAULT_BRAND_ID: BrandId = 'era'

/** Releases before this one used the folders and names shared with Cherry Studio. */
export const ERA_OWN_FOLDERS_SINCE = '0.4.2-0'

/** Legacy upstream default primary color used to detect untouched user preferences. */
export const LEGACY_DEFAULT_PRIMARY_COLOR = '#00b96b'

export interface BrandFeatures {
  readonly imageGeneration: boolean
  readonly cherryCloud: boolean
  /**
   * Cherry Studio's online services: usage analytics, crash reports, report upload, announcements, the model
   * catalog download, the skill marketplace, mobile app downloads and the country lookup on Cherry's token.
   */
  readonly cherryServices: boolean
  readonly dialogistAuth: boolean
  readonly atlasKnowledge: boolean
  /** Translation workspace in the sidebar. */
  readonly translation: boolean
  /** Code Mate (CLI tooling workspace) in the sidebar and the new-tab app menu. */
  readonly codeTools: boolean
  /** The assistant chat workspace. Era runs everything through agents, so it hides it. */
  readonly chatWorkspace: boolean
}

export interface BrandProfile {
  readonly id: BrandId
  readonly name: string
  readonly productName: string
  readonly shortName: string
  readonly mcpClientName: string
  readonly userAgentToken: string
  readonly assistantName: string
  readonly supportAgentName: string
  readonly doctorAgentName: string
  readonly appId: string
  readonly protocolScheme: string
  readonly websiteUrl: string
  readonly docsUrl: string
  readonly enterpriseUrl: string
  readonly repositoryUrl: string
  readonly repoUrl: string
  readonly releasesUrl: string
  readonly issuesUrl: string
  readonly primaryColor: string
  readonly primaryHoverColor: string
  readonly themeColorPresets: readonly string[]
  readonly windowBackground: {
    readonly light: string
    readonly dark: string
  }
  readonly titleBarSymbolColor: {
    readonly light: string
    readonly dark: string
  }
  readonly hasVideoBackdrop: boolean
  readonly hasVideoSpinner: boolean
  /**
   * Folders of a packaged build that keeps apart from Cherry Studio; null shares the upstream ones. Portable keeps
   * its `data` folder and uses only `portableHome`, a folder beside it.
   */
  readonly ownDataDirs: { readonly userData: string; readonly home: string; readonly portableHome: string } | null
  /** Language the app starts in before the user picks one in settings. */
  readonly defaultLanguage: 'ru-RU' | 'en-US'
  /** Cherry follows the OS locale; a localized product pins its own language instead. */
  readonly followSystemLanguage: boolean
  readonly features: BrandFeatures
}

/**
 * Providers that only serve mainland-China accounts (Chinese phone/ID, CNY billing). Era is a
 * Russian-market product, so offering them in the provider list would send people into a
 * signup they cannot complete. Globally available providers stay: `minimax-global`,
 * `moonshot-global`, `deepseek`, `zai` and the rest of the registry.
 */
export const ERA_HIDDEN_AI_PROVIDER_IDS: readonly string[] = [
  'zhipu',
  'silicon',
  'ocoolai',
  'alayanew',
  'aionly',
  'lanyun',
  'ph8',
  'sophnet',
  'ppio',
  'qiniu',
  'baichuan',
  'dashscope',
  'qwencloud',
  'stepfun',
  'doubao',
  'modelscope',
  'xirang',
  'tokenhub',
  'baidu-cloud',
  'longcat',
  'mimo'
]

export function isAiProviderHiddenForBrand(providerId: string, brand: BrandProfile = getActiveBrand()): boolean {
  if (brand.id !== 'era') return false
  return ERA_HIDDEN_AI_PROVIDER_IDS.includes(providerId)
}

export const BRAND_PROFILES: Readonly<Record<BrandId, BrandProfile>> = {
  era: {
    id: 'era',
    name: 'Era Agent',
    productName: 'Era Agent',
    shortName: 'Era',
    mcpClientName: 'era-agent',
    userAgentToken: 'EraAgent',
    assistantName: 'Era Assistant',
    supportAgentName: 'Era Support',
    doctorAgentName: 'Era Doctor',
    appId: 'ru.era-platform.agent',
    protocolScheme: 'era-agent',
    websiteUrl: 'https://era-platform.ru/',
    docsUrl: 'https://wiki.era-platform.ru/',
    enterpriseUrl: 'https://era-platform.ru/',
    repositoryUrl: 'https://github.com/usunrise88/era-agent',
    repoUrl: 'https://github.com/usunrise88/era-agent',
    releasesUrl: 'https://github.com/usunrise88/era-agent/releases',
    issuesUrl: 'https://github.com/usunrise88/era-agent/issues',
    primaryColor: '#E6372D',
    primaryHoverColor: '#C31919',
    themeColorPresets: ['#E6372D', '#C31919', '#23397B', '#231450', '#0E212C'],
    windowBackground: {
      light: '#F8F9FC',
      dark: '#07080B'
    },
    titleBarSymbolColor: {
      light: '#0E212C',
      dark: '#F3F4F8'
    },
    hasVideoBackdrop: true,
    hasVideoSpinner: true,
    ownDataDirs: { userData: 'EraAgent', home: '.era-agent', portableHome: 'era-agent-home' },
    defaultLanguage: 'ru-RU',
    followSystemLanguage: false,
    features: {
      imageGeneration: false,
      cherryCloud: false,
      cherryServices: false,
      dialogistAuth: true,
      atlasKnowledge: true,
      translation: false,
      codeTools: false,
      chatWorkspace: false
    }
  },
  cherry: {
    id: 'cherry',
    name: 'Cherry Studio',
    productName: 'Cherry Studio',
    shortName: 'Cherry',
    mcpClientName: 'Cherry Studio',
    userAgentToken: 'CherryStudio',
    assistantName: 'Cherry Assistant',
    supportAgentName: 'Cherry Support',
    doctorAgentName: 'Cherry Doctor',
    appId: 'com.kangfenmao.CherryStudio',
    protocolScheme: 'cherrystudio',
    websiteUrl: 'https://cherryai.com',
    docsUrl: 'https://cherryai.com/docs',
    enterpriseUrl: 'https://enterprise.cherry-ai.com',
    repositoryUrl: 'https://github.com/CherryHQ/cherry-studio',
    repoUrl: 'https://github.com/CherryHQ/cherry-studio',
    releasesUrl: 'https://github.com/CherryHQ/cherry-studio/releases',
    issuesUrl: 'https://github.com/CherryHQ/cherry-studio/issues/new/choose',
    primaryColor: LEGACY_DEFAULT_PRIMARY_COLOR,
    primaryHoverColor: '#009957',
    themeColorPresets: [LEGACY_DEFAULT_PRIMARY_COLOR, '#EF4444', '#F59E0B', '#3B82F6', '#8B5CF6'],
    windowBackground: {
      light: '#FFFFFF',
      dark: '#181818'
    },
    titleBarSymbolColor: {
      light: '#191919',
      dark: '#E8E8E8'
    },
    hasVideoBackdrop: false,
    hasVideoSpinner: false,
    ownDataDirs: null,
    defaultLanguage: 'en-US',
    followSystemLanguage: true,
    features: {
      imageGeneration: true,
      cherryCloud: true,
      cherryServices: true,
      dialogistAuth: false,
      atlasKnowledge: false,
      translation: true,
      codeTools: true,
      chatWorkspace: true
    }
  }
}

export function isBrandId(value: string | undefined): value is BrandId {
  return value !== undefined && (BRAND_IDS as readonly string[]).includes(value)
}

export function resolveBrandId(envBrand?: string, envEdition?: string): BrandId {
  const normalizedBrand = envBrand?.trim().toLowerCase()
  if (normalizedBrand) {
    if (isBrandId(normalizedBrand)) return normalizedBrand
    throw new Error(`Unsupported application brand: ${normalizedBrand}`)
  }

  const normalizedEdition = envEdition?.trim().toLowerCase()
  if (isBrandId(normalizedEdition)) {
    return normalizedEdition
  }

  return DEFAULT_BRAND_ID
}

declare const __APP_BRAND__: BrandId | undefined

export function getActiveBrandId(): BrandId {
  if (typeof __APP_BRAND__ !== 'undefined' && isBrandId(__APP_BRAND__)) {
    return __APP_BRAND__
  }
  return DEFAULT_BRAND_ID
}

export function getActiveBrand(): BrandProfile {
  return BRAND_PROFILES[getActiveBrandId()]
}

export function resolveBrandPrimaryColor(
  preferenceColor: string | undefined,
  brand: BrandProfile = getActiveBrand()
): string {
  const trimmed = preferenceColor?.trim()
  if (!trimmed) return brand.primaryColor
  if (brand.id !== 'cherry' && trimmed.toLowerCase() === LEGACY_DEFAULT_PRIMARY_COLOR) {
    return brand.primaryColor
  }
  return trimmed
}

export function getBrandAssistantName(locale?: string | null, brand: BrandProfile = getActiveBrand()): string {
  const normalized = locale?.toLowerCase()
  if (brand.id === 'cherry') {
    return normalized?.startsWith('zh') ? 'Cherry 助手' : brand.assistantName
  }
  return normalized?.startsWith('ru') ? `${brand.shortName} Ассистент` : brand.assistantName
}

export function getBrandI18nVariables(
  locale?: string | null,
  brand: BrandProfile = getActiveBrand()
): Record<string, string> {
  return {
    brandName: brand.name,
    brandShortName: brand.shortName,
    brandMcpClientName: brand.mcpClientName,
    brandUserAgentToken: brand.userAgentToken,
    brandProtocolScheme: brand.protocolScheme,
    brandAssistantName: getBrandAssistantName(locale, brand),
    brandSupportAgentName: brand.supportAgentName,
    brandDoctorAgentName: brand.doctorAgentName,
    brandWebsiteUrl: brand.websiteUrl,
    brandDocsUrl: brand.docsUrl,
    brandRepoUrl: brand.repoUrl
  }
}

export function applyBrandMacros(text: string, brand: BrandProfile = getActiveBrand(), locale?: string | null): string {
  if (!text.includes('{{')) return text
  const vars = getBrandI18nVariables(locale, brand)
  return text.replace(/\{\{\s*(brand\w+)\s*\}\}/g, (match, key: string) =>
    Object.hasOwn(vars, key) ? vars[key] : match
  )
}
