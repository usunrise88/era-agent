import * as z from 'zod'

export const ICONOIR_AVATAR_PREFIX = 'iconoir:' as const
export const ICONOIR_AVATAR_TOKEN_REGEX = /^iconoir:[a-z0-9-]+$/

export const DEFAULT_NEUTRAL_ASSISTANT_ICON = 'iconoir:sparks' as const
export const DEFAULT_NEUTRAL_CHAT_ICON = 'iconoir:chat-bubble' as const
export const DEFAULT_NEUTRAL_SUPPORT_ICON = 'iconoir:shield-check' as const

export interface NeutralSymbolItem {
  readonly symbol: string
  readonly label: string
  readonly keywords: readonly string[]
}

/** Restrained neutral pictograms that satisfy `z.emoji()` and `toAvatarEmoji()` without cartoon smileys. */
export const NEUTRAL_SYMBOL_CATALOG: readonly NeutralSymbolItem[] = [
  { symbol: '⚙️', label: 'Settings', keywords: ['настройки', 'система', 'settings', 'gear'] },
  { symbol: '📄', label: 'Document', keywords: ['документ', 'страница', 'document', 'file'] },
  { symbol: '📁', label: 'Folder', keywords: ['папка', 'каталог', 'folder'] },
  { symbol: '🗂️', label: 'Index', keywords: ['индекс', 'картотека', 'index', 'files'] },
  { symbol: '📋', label: 'Clipboard', keywords: ['список', 'буфер', 'clipboard', 'checklist'] },
  { symbol: '📝', label: 'Memo', keywords: ['заметка', 'текст', 'memo', 'note'] },
  { symbol: '📌', label: 'Pin', keywords: ['пин', 'закрепить', 'pin'] },
  { symbol: '🔍', label: 'Search', keywords: ['поиск', 'анализ', 'search'] },
  { symbol: '🔒', label: 'Lock', keywords: ['замок', 'безопасность', 'lock'] },
  { symbol: '🔑', label: 'Key', keywords: ['ключ', 'доступ', 'key'] },
  { symbol: '🛡️', label: 'Shield', keywords: ['щит', 'защита', 'shield'] },
  { symbol: '📊', label: 'Analytics', keywords: ['аналитика', 'отчёт', 'chart'] },
  { symbol: '📈', label: 'Growth', keywords: ['рост', 'тренд', 'trend'] },
  { symbol: '🧭', label: 'Compass', keywords: ['компас', 'навигация', 'compass'] },
  { symbol: '💼', label: 'Briefcase', keywords: ['работа', 'портфель', 'work'] },
  { symbol: '🏢', label: 'Enterprise', keywords: ['офис', 'компания', 'office'] },
  { symbol: '💬', label: 'Chat', keywords: ['чат', 'диалог', 'chat'] },
  { symbol: '🌐', label: 'Globe', keywords: ['сеть', 'веб', 'globe'] },
  { symbol: '⌨️', label: 'Keyboard', keywords: ['клавиатура', 'ввод', 'keyboard'] },
  { symbol: '🖥️', label: 'Workstation', keywords: ['компьютер', 'терминал', 'desktop'] },
  { symbol: '🔌', label: 'Integration', keywords: ['интеграция', 'подключение', 'plugin'] },
  { symbol: '⚖️', label: 'Compliance', keywords: ['закон', 'баланс', 'правила', 'legal'] },
  { symbol: '📐', label: 'Architecture', keywords: ['архитектура', 'чертёж', 'ruler'] },
  { symbol: '🏛️', label: 'Governance', keywords: ['управление', 'структура', 'governance'] },
  { symbol: '✏️', label: 'Edit', keywords: ['правка', 'редактор', 'edit'] },
  { symbol: '📎', label: 'Attachment', keywords: ['вложение', 'скрепка', 'clip'] },
  { symbol: '🔖', label: 'Bookmark', keywords: ['закладка', 'метка', 'bookmark'] },
  { symbol: '🏷️', label: 'Tag', keywords: ['тег', 'ярлык', 'tag'] },
  { symbol: '⏱️', label: 'Timer', keywords: ['таймер', 'время', 'timer'] },
  { symbol: '⚡', label: 'Action', keywords: ['действие', 'быстро', 'action'] },
  { symbol: '✨', label: 'Sparks', keywords: ['интеллект', 'ассистент', 'sparks'] },
  { symbol: '☑️', label: 'Checked', keywords: ['готово', 'выполнено', 'check'] }
]

export const RANDOM_NEUTRAL_AVATAR_TOKENS: readonly string[] = [
  'iconoir:sparks',
  'iconoir:code',
  'iconoir:briefcase',
  'iconoir:graph-up',
  'iconoir:shield-check',
  'iconoir:page',
  'iconoir:compass',
  'iconoir:chat-bubble',
  'iconoir:terminal',
  'iconoir:database',
  'iconoir:open-book',
  'iconoir:globe',
  'iconoir:search',
  'iconoir:wrench',
  'iconoir:kanban-board',
  'iconoir:network',
  'iconoir:cpu',
  'iconoir:clipboard-check',
  'iconoir:lock',
  'iconoir:stats-report'
].map((token) => (token === 'iconoir:briefcase' ? 'iconoir:suitcase' : token))

export function isIconoirAvatarToken(value: string | undefined | null): value is `iconoir:${string}` {
  return typeof value === 'string' && ICONOIR_AVATAR_TOKEN_REGEX.test(value.trim())
}

export function parseIconoirAvatarSlug(value: string | undefined | null): string | null {
  if (!isIconoirAvatarToken(value)) return null
  return value.trim().slice(ICONOIR_AVATAR_PREFIX.length)
}

export const AvatarEmojiSchema = z.union([z.emoji(), z.string().regex(ICONOIR_AVATAR_TOKEN_REGEX).max(64)])
export const AvatarEmojiMax64Schema = z.union([z.emoji().max(64), z.string().regex(ICONOIR_AVATAR_TOKEN_REGEX).max(64)])
