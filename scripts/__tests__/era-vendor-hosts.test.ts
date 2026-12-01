/**
 * Every source file that names a Cherry Studio or analytics destination, with why Era stays silent.
 * A merge from upstream that adds one fails here until somebody has checked what Era does with it,
 * and gated it behind `features.cherryServices` if it sends anything on its own.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const VENDOR_DESTINATION =
  /cherry-ai\.com|cherryai\.com|cherryin\.|posthog\.com|ingest(\.[a-z]+)?\.sentry\.io|from '@sentry\/|from 'posthog-node'|import\('posthog-node'\)|import\('@cherrystudio\/analytics-client'\)|new AnalyticsClient|(raw\.githubusercontent\.com|raw\.gitcode\.com|api\.github\.com\/repos|api\.gitcode\.com\/api\/v5\/repos)\/CherryHQ|ipinfo\.io|internetdata\.io|apps\.apple\.com\/app\/id6809783714|testflight\.apple\.com/

const REVIEWED: Record<string, string> = {
  // Senders, off in Era behind `features.cherryServices`.
  'src/main/services/AnalyticsService.ts': 'gated: data collection consent is never given',
  'src/main/services/OfficialAnnouncementService.ts': 'gated: conditional service',
  'src/main/services/errorReporting/ErrorReportingService.ts': 'gated: onInit returns',
  'src/main/services/errorReporting/sentry.ts': 'gated: initSentry returns',
  'src/renderer/services/sentry.ts': 'gated: initSentry returns',
  'src/shared/utils/diagnostics.ts': 'gated: only the upload client requests it',
  'src/main/services/AppUpdaterService.ts': 'Era reads its GitHub releases instead',
  'src/main/services/cherryCloud/CherryCloudService.ts': 'conditional on features.cherryCloud',
  'src/renderer/services/cherryCloudAccountPortal.ts': 'only behind features.cherryCloud',
  'src/shared/data/presets/cherryai.ts': 'the CherryAI provider is not seeded for Dialogist brands',
  'src/main/services/ProviderRegistryUpdaterService.ts': 'gated: conditional service',
  'src/main/services/RegionService.ts': 'gated: no country lookup',
  'src/shared/utils/cherrySkillMarketplace.ts': 'gated: the client refuses; also the source id of installed skills',
  'src/main/utils/mobileAppDownload.ts': 'gated: refuses without a request',
  'src/renderer/pages/settings/DeviceConnectionsSettings/MobileAppDownload.tsx': 'only behind features.cherryServices',

  // Links the user opens, or strings that are never requested.
  'packages/provider-registry/src/providers/ppio.ts': 'documentation link of a hidden provider',
  'src/main/ai/provider/constants.ts': 'app URL header for a third-party provider',
  'src/main/data/db/seeding/seeders/builtinMcpServerSeeder.ts': 'compares a stored reference string',
  'src/main/services/AppMenuService.ts': 'Cherry brand menu links',
  'src/main/services/MainWindowService.ts': 'download link on macOS under Rosetta',
  'src/renderer/components/feedback/DiagnosticBundlePanel.tsx': 'Cherry brand support address',
  'src/renderer/components/feedback/FeedbackDialog.tsx': 'Cherry brand support address',
  'src/renderer/components/layout/HelpMenu.tsx': 'Cherry brand documentation link',
  'src/renderer/components/layout/TabsProvider.tsx': 'base for parsing relative URLs',
  'src/renderer/pages/settings/AboutSettings/AboutSettings.tsx': 'Cherry brand links',
  'src/renderer/pages/settings/DataSettings/NotionSettings.tsx': 'documentation link',
  'src/renderer/pages/settings/DataSettings/S3Settings.tsx': 'documentation link',
  'src/renderer/pages/settings/DataSettings/SiyuanSettings.tsx': 'documentation link',
  'src/renderer/services/oauth.ts': 'app name in a third-party sign-in URL',
  'src/shared/data/presets/mcpServers.ts': 'documentation link',
  'src/shared/types/miniAppManifest.ts': 'allowed origin of official mini apps',
  'src/shared/utils/brand.ts': 'the Cherry brand profile'
}

const projectRoot = path.join(import.meta.dirname, '..', '..')

function sourceFiles(directory: string): string[] {
  return readdirSync(path.join(projectRoot, directory), { withFileTypes: true }).flatMap((entry) => {
    const file = `${directory}/${entry.name}`
    if (entry.isDirectory()) {
      return ['__tests__', 'node_modules', 'dist'].includes(entry.name) ? [] : sourceFiles(file)
    }
    return /\.(ts|tsx|js|mjs|cjs|html)$/.test(file) && !/\.test\.|\.d\.ts$/.test(file) ? [file] : []
  })
}

describe('Era vendor destinations', () => {
  it('names Cherry Studio and analytics hosts only in reviewed files', () => {
    const packages = readdirSync(path.join(projectRoot, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `packages/${entry.name}`)
    const found = ['src', ...packages]
      .flatMap(sourceFiles)
      .filter((file) => file.startsWith('src/') || file.includes('/src/'))
      .filter((file) => VENDOR_DESTINATION.test(readFileSync(path.join(projectRoot, file), 'utf8')))

    expect(found.sort()).toEqual(Object.keys(REVIEWED).sort())
  })
})
