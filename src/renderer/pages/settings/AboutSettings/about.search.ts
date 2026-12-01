import { getActiveBrand } from '@shared/utils/brand'

import type { SettingsSearchEntry } from '../settingsSearch/types'

export const route = '/settings/about'

// Actionable rows only: version info lines stay out per D8. Cherry's portable build
// hides the update rows — acceptable declared exception: other builds always render
// them, and a portable jump degrades silently.
export const entries: SettingsSearchEntry[] = [
  {
    anchorId: 'auto-check-update',
    titleKey: 'settings.general.auto_check_update.title',
    groupKey: 'settings.about.label',
    aliases: ['update', '更新']
  },
  ...(getActiveBrand().features.dialogistAuth
    ? [{ anchorId: 'connection-check', titleKey: 'connection_check.title', groupKey: 'settings.about.label' }]
    : []),
  ...(getActiveBrand().features.cherryServices
    ? []
    : [{ anchorId: 'error-report', titleKey: 'error_report.title', groupKey: 'settings.about.label' }]),
  {
    anchorId: 'debug-tools',
    titleKey: 'settings.about.debug.title',
    groupKey: 'settings.about.label'
  }
]
