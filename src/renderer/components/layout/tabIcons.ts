import {
  ChatBubble,
  Clock,
  Code,
  CursorPointer,
  Folder,
  Globe,
  Notes,
  PageSearch,
  Palette,
  Rocket,
  Scanning,
  Settings,
  Shop,
  Sparks,
  Translate,
  ViewGrid
} from 'iconoir-react'
import type { ComponentType, SVGProps } from 'react'
import { createElement } from 'react'

import type { Tab } from '@renderer/hooks/tab'
import { parseAppRouteUrl } from '@renderer/utils/appRouteUrl'

export type IconComponent = React.FC<{ size?: number; strokeWidth?: number; className?: string }>

function wrapIconoir(Icon: ComponentType<SVGProps<SVGSVGElement>>): IconComponent {
  return function WrappedTabIcon({ size = 14, strokeWidth = 1.65, className }) {
    return createElement(Icon, { width: size, height: size, strokeWidth, className, 'aria-hidden': true })
  }
}

const ChatIcon = wrapIconoir(ChatBubble)
const GlobeIcon = wrapIconoir(Globe)

// ─── Route → Icon mapping ─────────────────────────────────────────────────────

export const ROUTE_ICONS: Record<string, IconComponent> = {
  '/app/chat': ChatIcon,
  '/app/browser': GlobeIcon,
  '/app/agents': wrapIconoir(CursorPointer),
  '/app/scheduled-tasks': wrapIconoir(Clock),
  '/app/paintings': wrapIconoir(Palette),
  '/app/marketplace': wrapIconoir(Shop),
  '/app/translate': wrapIconoir(Translate),
  '/app/mini-app': wrapIconoir(ViewGrid),
  '/app/launchpad': wrapIconoir(Rocket),
  '/app/knowledge': wrapIconoir(PageSearch),
  '/app/file-preview': wrapIconoir(Scanning),
  '/app/files': wrapIconoir(Folder),
  '/app/code': wrapIconoir(Code),
  '/app/notes': wrapIconoir(Notes),
  '/app/release-notes': wrapIconoir(Sparks),
  '/settings': wrapIconoir(Settings)
}

export function getTabIcon(tab: Tab): IconComponent {
  if (tab.type === 'webview') return GlobeIcon
  const pathname = parseAppRouteUrl(tab.url)?.pathname ?? '/'
  const segments = pathname.split('/').filter(Boolean)
  const key = segments[0] === 'app' && segments.length >= 2 ? '/app/' + segments[1] : '/' + (segments[0] || '')
  return ROUTE_ICONS[key] || ChatIcon
}
