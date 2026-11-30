import {
  Activity,
  Archive,
  AtSign,
  Attachment,
  BadgeCheck,
  Bookmark,
  BookStack,
  Box,
  Bug,
  Building,
  Calendar,
  CandlestickChart,
  ChatBubble,
  ClipboardCheck,
  Clock,
  Code,
  CodeBrackets,
  Community,
  Compass,
  Cpu,
  Dashboard,
  Database,
  Desk,
  EditPencil,
  Eye,
  Filter,
  Fingerprint,
  Flash,
  Folder,
  GitBranch,
  GitCommit,
  Globe,
  GraphUp,
  GridPlus,
  Group,
  JournalPage,
  KanbanBoard,
  Key,
  Lock,
  MagicWand,
  Mail,
  MessageText,
  Network,
  Notes,
  OpenBook,
  Page,
  Phone,
  Pin,
  Presentation,
  PrivacyPolicy,
  Reports,
  RssFeed,
  Search,
  SendDiagonal,
  Server,
  Settings,
  SettingsProfiles,
  ShareAndroid,
  Shield,
  ShieldCheck,
  SigmaFunction,
  Sparks,
  StatsReport,
  StatsUpSquare,
  Suitcase,
  Table,
  TaskList,
  Terminal,
  User,
  Wallet,
  WarningTriangle,
  Wrench
} from 'iconoir-react'
import type { ComponentType, FC, ReactNode, SVGProps } from 'react'
import { useEffect, useState } from 'react'

import { EmojiIcon } from '@cherrystudio/ui'
import { cn } from '@renderer/utils/style'
import { isIconoirAvatarToken, parseIconoirAvatarSlug } from '@shared/utils/avatarIcon'

type IconoirIconComponent = ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number | string }>

export const NEUTRAL_ICONOIR_COMPONENTS: Readonly<Record<string, IconoirIconComponent>> = {
  // Work
  suitcase: Suitcase,
  desk: Desk,
  calendar: Calendar,
  clock: Clock,
  'clipboard-check': ClipboardCheck,
  'task-list': TaskList,
  presentation: Presentation,
  building: Building,
  wallet: Wallet,
  // Analytics
  'graph-up': GraphUp,
  'stats-report': StatsReport,
  'candlestick-chart': CandlestickChart,
  'stats-up-square': StatsUpSquare,
  reports: Reports,
  table: Table,
  dashboard: Dashboard,
  activity: Activity,
  'sigma-function': SigmaFunction,
  // Code
  code: Code,
  terminal: Terminal,
  'git-branch': GitBranch,
  'git-commit': GitCommit,
  cpu: Cpu,
  database: Database,
  server: Server,
  bug: Bug,
  'code-brackets': CodeBrackets,
  // Documents
  page: Page,
  'open-book': OpenBook,
  'book-stack': BookStack,
  folder: Folder,
  archive: Archive,
  notes: Notes,
  'edit-pencil': EditPencil,
  'journal-page': JournalPage,
  attachment: Attachment,
  // Communications
  'chat-bubble': ChatBubble,
  'message-text': MessageText,
  mail: Mail,
  'send-diagonal': SendDiagonal,
  phone: Phone,
  globe: Globe,
  'share-android': ShareAndroid,
  'at-sign': AtSign,
  'rss-feed': RssFeed,
  // Security
  shield: Shield,
  'shield-check': ShieldCheck,
  lock: Lock,
  key: Key,
  eye: Eye,
  fingerprint: Fingerprint,
  'privacy-policy': PrivacyPolicy,
  'badge-check': BadgeCheck,
  'warning-triangle': WarningTriangle,
  // Tools
  wrench: Wrench,
  settings: Settings,
  filter: Filter,
  search: Search,
  compass: Compass,
  flash: Flash,
  sparks: Sparks,
  'magic-wand': MagicWand,
  'settings-profiles': SettingsProfiles,
  // Organization
  group: Group,
  user: User,
  community: Community,
  network: Network,
  'kanban-board': KanbanBoard,
  box: Box,
  'grid-plus': GridPlus,
  pin: Pin,
  bookmark: Bookmark
}

let allIcons: ReadonlyMap<string, IconoirIconComponent> | undefined

/** Draws once the full set has loaded. Not `lazy()`: Suspense holds its reveals back by 300ms. */
function LoadedIcon({ slug, ...props }: SVGProps<SVGSVGElement> & { slug: string }) {
  const [icons, setIcons] = useState(() => allIcons)
  useEffect(() => {
    if (icons) return
    void import('./iconoirRegistry').then(({ ICONOIR_ICONS }) => {
      allIcons = ICONOIR_ICONS
      setIcons(ICONOIR_ICONS)
    })
  }, [icons])
  if (!icons) return <svg {...props} />
  const Icon = icons.get(slug) ?? Sparks
  return <Icon {...props} />
}

const deferredIcons = new Map<string, IconoirIconComponent>()

/** Any icon beyond the bundled ones; an unknown slug draws `Sparks`. */
function deferredIcon(slug: string): IconoirIconComponent {
  let Icon = deferredIcons.get(slug)
  if (!Icon) {
    Icon = (props) => <LoadedIcon {...props} slug={slug} />
    deferredIcons.set(slug, Icon)
  }
  return Icon
}

export function getNeutralIconComponent(value: string | undefined | null): IconoirIconComponent | null {
  const slug = parseIconoirAvatarSlug(value)
  if (!slug) return null
  return Object.hasOwn(NEUTRAL_ICONOIR_COMPONENTS, slug) ? NEUTRAL_ICONOIR_COMPONENTS[slug] : deferredIcon(slug)
}

export interface NeutralAvatarGlyphProps {
  value: string
  size?: number
  className?: string
  strokeWidth?: number
}

/**
 * Renders either a monochrome Iconoir SVG icon (for `iconoir:<slug>` tokens) or
 * falls back cleanly to the saved emoji string for full backward compatibility.
 */
export const NeutralAvatarGlyph: FC<NeutralAvatarGlyphProps> = ({ value, size = 18, className, strokeWidth = 1.7 }) => {
  const Icon = getNeutralIconComponent(value)
  if (Icon) {
    return (
      <Icon
        aria-hidden="true"
        data-iconoir-token={value}
        width={size}
        height={size}
        strokeWidth={strokeWidth}
        className={cn('shrink-0 text-current', className)}
      />
    )
  }

  return <span className={cn('leading-none', className)}>{value}</span>
}

/** A line of plain text with every `iconoir:<slug>` token in it drawn as its icon. */
export function drawIconoirTokens(text: string): ReactNode {
  const parts = text.split(/(iconoir:[a-z0-9-]+)/)
  if (parts.length === 1) return text
  return parts.map((part, index) =>
    index % 2 ? <NeutralAvatarGlyph key={index} value={part} size={13} className="inline align-text-bottom" /> : part
  )
}

export interface NeutralEmojiIconProps {
  emoji: string
  size?: number
  fontSize?: number
  fluid?: boolean
  className?: string
  shape?: 'circle' | 'rounded'
}

/**
 * Renders an avatar icon token (`iconoir:<slug>`) inside a calm monochrome badge
 * or delegates legacy Unicode emojis to `EmojiIcon`.
 */
export const NeutralEmojiIcon: FC<NeutralEmojiIconProps> = ({
  emoji,
  size = 26,
  fontSize,
  fluid = false,
  className,
  shape = 'circle'
}) => {
  if (isIconoirAvatarToken(emoji)) {
    const iconSize = fluid ? '58%' : Math.max(11, Math.round(size * 0.58))
    const Icon = getNeutralIconComponent(emoji) ?? Sparks

    return (
      <span
        aria-hidden="true"
        data-iconoir-token={emoji}
        style={fluid ? undefined : { width: size, height: size }}
        className={cn(
          'inline-flex shrink-0 items-center justify-center border border-border bg-muted/60 text-foreground/85',
          shape === 'circle' ? 'rounded-full' : 'rounded-md',
          fluid && 'h-full w-full',
          className
        )}>
        <Icon width={iconSize} height={iconSize} strokeWidth={1.7} />
      </span>
    )
  }

  return <EmojiIcon emoji={emoji} size={size} fontSize={fontSize} fluid={fluid} className={className} />
}
