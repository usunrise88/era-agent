import {
  ChatBubble,
  ChatLines,
  Clock,
  Code,
  Database,
  Folder,
  Notes,
  Package,
  Page,
  PageSearch,
  Palette,
  Shop,
  Sparks,
  Translate,
  ViewGrid
} from 'iconoir-react'
import { Bot } from 'lucide-react'
import type { ComponentType, ReactNode, SVGProps } from 'react'

import type { SidebarAppId } from '@renderer/utils/sidebar'

export interface SidebarIconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string
  strokeWidth?: number | string
}

type SidebarIconComponent = (props: SidebarIconProps) => ReactNode

function wrapLucide(
  Icon: ComponentType<{ size?: number | string; strokeWidth?: number | string }>
): SidebarIconComponent {
  return function WrappedSidebarIcon({ size = 18, strokeWidth = 1.65, ...rest }: SidebarIconProps) {
    return <Icon size={size} strokeWidth={strokeWidth} {...(rest as Record<string, unknown>)} />
  }
}

function wrapIconoir(Icon: ComponentType<SVGProps<SVGSVGElement>>): SidebarIconComponent {
  return function WrappedSidebarIcon({ size = 18, strokeWidth = 1.65, ...rest }: SidebarIconProps) {
    return <Icon width={size} height={size} strokeWidth={strokeWidth} {...rest} />
  }
}

/**
 * Strict linear Iconoir glyphs for every built-in sidebar app. Keyed by the
 * `SidebarAppId` union so the compiler enforces full coverage.
 */
export const SIDEBAR_ICON_COMPONENTS = {
  assistants: wrapIconoir(ChatBubble),
  agents: wrapLucide(Bot),
  scheduled_tasks: wrapIconoir(Clock),
  paintings: wrapIconoir(Palette),
  marketplace: wrapIconoir(Shop),
  translate: wrapIconoir(Translate),
  mini_app: wrapIconoir(ViewGrid),
  knowledge: wrapIconoir(PageSearch),
  files: wrapIconoir(Folder),
  code_tools: wrapIconoir(Code),
  notes: wrapIconoir(Notes)
} satisfies Record<SidebarAppId, SidebarIconComponent>

const RESOURCE_ICON_COMPONENTS = {
  knowledgeBase: wrapIconoir(Database),
  topic: wrapIconoir(ChatLines),
  agentSession: wrapIconoir(Sparks),
  fileEntry: wrapIconoir(Page),
  miniApp: wrapIconoir(Package)
}

const NAVIGATION_ICON_COMPONENTS = { ...SIDEBAR_ICON_COMPONENTS, ...RESOURCE_ICON_COMPONENTS }
type SidebarGlyph = keyof typeof NAVIGATION_ICON_COMPONENTS

export function SidebarIcon({
  icon,
  active = false,
  strokeWidth,
  ...props
}: SidebarIconProps & { icon: SidebarGlyph; active?: boolean }) {
  const Glyph = NAVIGATION_ICON_COMPONENTS[icon]
  return <Glyph {...props} strokeWidth={strokeWidth ?? (active ? 1.95 : 1.6)} />
}
