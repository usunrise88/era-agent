import { defaultServiceInstances } from '@test-mocks/main/application'
import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BaseService } from '@main/core/lifecycle'
import { t } from '@main/i18n'
import type { LanguageVarious } from '@shared/data/preference/preferenceTypes'
import { getActiveBrand } from '@shared/utils/brand'

const { menu } = vi.hoisted(() => ({
  menu: {
    buildFromTemplate: vi.fn((template: MenuItemConstructorOptions[]) => ({ template })),
    setApplicationMenu: vi.fn()
  }
}))

vi.mock('electron', () => ({
  app: { name: 'Cherry Studio', getLocale: () => 'en-US', on: vi.fn(), off: vi.fn() },
  BrowserWindow: { getFocusedWindow: () => null },
  Menu: menu
}))

import { AppMenuService } from '../AppMenuService'

const realPlatform = process.platform

describe('AppMenuService official website', () => {
  let service: AppMenuService

  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    BaseService.resetInstances()
    MockMainPreferenceServiceUtils.resetMocks()
    service = new AppMenuService()
  })

  afterEach(async () => {
    await service._doDestroy()
    Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
  })

  function helpMenu(): MenuItemConstructorOptions[] {
    const template = menu.buildFromTemplate.mock.calls.at(-1)?.[0] as MenuItemConstructorOptions[]
    return template.at(-1)?.submenu as MenuItemConstructorOptions[]
  }

  async function expectSiteAndDocs(language: LanguageVarious, websiteUrl: string, docsUrl: string): Promise<void> {
    MockMainPreferenceServiceUtils.setPreferenceValue('app.language', language)
    await service._doInit()
    const help = helpMenu()

    for (const [label, url] of [
      [t('appMenu.website'), websiteUrl],
      [t('appMenu.documentation'), docsUrl]
    ]) {
      const item = help.find((entry) => entry.label === label)
      expect(item?.click).toBeTypeOf('function')
      item?.click?.(undefined as never, undefined, undefined as never)
      expect(defaultServiceInstances.MainWindowService.openWebsite).toHaveBeenCalledWith(url)
    }
  }

  // Every brand except Cherry has one site and one docs URL, so the app language must not
  // change the destination — a Chinese system locale is not a reason to leave the brand.
  it.each(['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const)(
    'opens the brand site and docs for %s when the brand does not localize them',
    async (language) => {
      const brand = getActiveBrand()
      await expectSiteAndDocs(language, brand.websiteUrl, brand.docsUrl)
    }
  )

  // Cherry is the one brand that splits its site by Chinese locale.
  describe.skipIf(getActiveBrand().id !== 'cherry')('Cherry localized sites', () => {
    it.each([
      ['zh-CN', 'https://cherryai.com.cn'],
      ['zh-TW', 'https://cherryai.com.cn'],
      ['en-US', 'https://cherryai.com'],
      ['ja-JP', 'https://cherryai.com']
    ] as const)('opens the official site and documentation for %s', async (language, websiteUrl) => {
      await expectSiteAndDocs(language, websiteUrl, `${websiteUrl}/docs`)
    })
  })
})
