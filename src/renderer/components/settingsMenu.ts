import {
  Activity,
  Antenna,
  Archive,
  Bell,
  Box,
  Cloud,
  Code,
  ControlSlider,
  Crop,
  CursorPointer,
  Flash,
  Globe,
  HardDrive,
  InfoCircle,
  InputField,
  KeyCommand,
  MultiWindow,
  Package,
  Palette,
  PlugTypeA,
  Scanning,
  Search,
  ServerConnection,
  SmartphoneDevice,
  SoundHigh,
  Suitcase,
  Terminal,
  User
} from 'iconoir-react'
import type { ComponentType, ReactNode, SVGProps } from 'react'
import { createElement } from 'react'

import { parseAppRouteUrl } from '@renderer/utils/appRouteUrl'
import { isSettingsPath } from '@shared/data/types/settingsPath'

function menuIcon(Icon: ComponentType<SVGProps<SVGSVGElement>>): ReactNode {
  return createElement(Icon, { width: 16, height: 16, strokeWidth: 1.65 })
}

/** Resolve the section label without changing the default settings tab title. */
export function getSettingsSectionTitleKey(url: string): string | undefined {
  if (!isSettingsPath(url)) return undefined
  const pathname = parseAppRouteUrl(url)?.pathname
  if (pathname === undefined) return undefined
  return (
    settingsMenu.find(({ route }) => pathname === route || pathname.startsWith(`${route}/`))?.titleKey ??
    (pathname === '/settings/search' ? 'common.search' : undefined)
  )
}
export interface SettingsMenuEntry {
  /** Settings section route; also the aggregation key for `.search.ts` leaves */
  route: string
  /** i18n key of the menu title — always searchable as the section baseline */
  titleKey: string
  icon: ReactNode
  /** Group title key (`settings.menuGroups.*`); omitted for the ungrouped head section */
  groupKey?: string
}

export const BUILTIN_TOOLS_GROUP_KEY = 'settings.menuGroups.builtinTools'

/**
 * Single source of truth for the settings sidebar menu.
 * Array order = menu render order = search tie-break order.
 * Adding a settings section requires registering it here, which also makes its
 * title searchable — the settings search baseline is structural, not manual.
 */
export const settingsMenu: readonly SettingsMenuEntry[] = [
  { route: '/settings/profile', titleKey: 'settings.profile.title', icon: menuIcon(User) },
  { route: '/settings/provider', titleKey: 'settings.provider.title', icon: menuIcon(Cloud) },
  { route: '/settings/model', titleKey: 'settings.model', icon: menuIcon(Package) },
  {
    route: '/settings/local-models',
    titleKey: 'settings.dependencies.localModels.title',
    icon: menuIcon(Box)
  },
  { route: '/settings/api-gateway', titleKey: 'apiGateway.title', icon: menuIcon(ServerConnection) },
  {
    route: '/settings/mcp',
    titleKey: 'agent.settings.toolsMcp.mcp.tab',
    icon: menuIcon(PlugTypeA),
    groupKey: 'settings.menuGroups.capabilities'
  },
  {
    route: '/settings/skills',
    titleKey: 'settings.skills.title',
    icon: menuIcon(Suitcase),
    groupKey: 'settings.menuGroups.capabilities'
  },
  {
    route: '/settings/prompts',
    titleKey: 'settings.prompts.title',
    icon: menuIcon(Flash),
    groupKey: BUILTIN_TOOLS_GROUP_KEY
  },
  {
    route: '/settings/computer-use',
    titleKey: 'settings.computerUse.title',
    icon: menuIcon(CursorPointer),
    groupKey: BUILTIN_TOOLS_GROUP_KEY
  },
  {
    route: '/settings/browser',
    titleKey: 'settings.browser.title',
    icon: menuIcon(Globe),
    groupKey: BUILTIN_TOOLS_GROUP_KEY
  },
  {
    route: '/settings/websearch',
    titleKey: 'settings.tool.websearch.title',
    icon: menuIcon(Search),
    groupKey: BUILTIN_TOOLS_GROUP_KEY
  },
  {
    route: '/settings/file-processing',
    titleKey: 'settings.tool.file_processing.features.document_to_markdown.title',
    icon: menuIcon(Code),
    groupKey: BUILTIN_TOOLS_GROUP_KEY
  },
  {
    route: '/settings/ocr',
    titleKey: 'settings.tool.file_processing.features.image_to_text.title',
    icon: menuIcon(Scanning),
    groupKey: BUILTIN_TOOLS_GROUP_KEY
  },
  {
    route: '/settings/general',
    titleKey: 'settings.general.common.title',
    icon: menuIcon(ControlSlider),
    groupKey: 'settings.menuGroups.personal'
  },
  {
    route: '/settings/appearance',
    titleKey: 'settings.appearance.title',
    icon: menuIcon(Palette),
    groupKey: 'settings.menuGroups.personal'
  },
  {
    route: '/settings/notifications',
    titleKey: 'settings.notification.title',
    icon: menuIcon(Bell),
    groupKey: 'settings.menuGroups.personal'
  },
  {
    route: '/settings/voice',
    titleKey: 'settings.voice.title',
    icon: menuIcon(SoundHigh),
    groupKey: 'settings.menuGroups.personal'
  },
  {
    route: '/settings/data',
    titleKey: 'settings.data.title',
    icon: menuIcon(HardDrive),
    groupKey: 'settings.menuGroups.personal'
  },
  {
    route: '/settings/archive',
    titleKey: 'settings.data.trash.title',
    icon: menuIcon(Archive),
    groupKey: 'settings.menuGroups.personal'
  },
  {
    route: '/settings/usage',
    titleKey: 'settings.usage.title',
    icon: menuIcon(Activity),
    groupKey: 'settings.menuGroups.personal'
  },
  {
    route: '/settings/channels',
    titleKey: 'settings.channels.title',
    icon: menuIcon(Antenna),
    groupKey: 'settings.menuGroups.automation'
  },
  {
    route: '/settings/device-connections',
    titleKey: 'deviceConnections.title',
    icon: menuIcon(SmartphoneDevice),
    groupKey: 'settings.menuGroups.automation'
  },
  {
    route: '/settings/shortcut',
    titleKey: 'settings.shortcuts.title',
    icon: menuIcon(KeyCommand),
    groupKey: 'settings.menuGroups.automation'
  },
  {
    route: '/settings/quick-assistant',
    titleKey: 'settings.quickAssistant.title',
    icon: menuIcon(MultiWindow),
    groupKey: 'settings.menuGroups.automation'
  },
  {
    route: '/settings/selection-assistant',
    titleKey: 'selection.name',
    icon: menuIcon(InputField),
    groupKey: 'settings.menuGroups.automation'
  },
  {
    route: '/settings/screenshot',
    titleKey: 'settings.screenshot.title',
    icon: menuIcon(Crop),
    groupKey: 'settings.menuGroups.automation'
  },
  {
    route: '/settings/dependencies',
    titleKey: 'settings.dependencies.title',
    icon: menuIcon(Terminal),
    groupKey: 'settings.menuGroups.system'
  },
  {
    route: '/settings/about',
    titleKey: 'settings.about.label',
    icon: menuIcon(InfoCircle),
    groupKey: 'settings.menuGroups.system'
  }
]
