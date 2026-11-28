import * as z from 'zod'

export const ICONOIR_AVATAR_PREFIX = 'iconoir:' as const
export const ICONOIR_AVATAR_TOKEN_REGEX = /^iconoir:[a-z0-9-]+$/

export const DEFAULT_NEUTRAL_ASSISTANT_ICON = 'iconoir:sparks' as const
export const DEFAULT_NEUTRAL_CHAT_ICON = 'iconoir:chat-bubble' as const
export const DEFAULT_NEUTRAL_SUPPORT_ICON = 'iconoir:shield-check' as const

export type NeutralIconCategoryId =
  | 'work'
  | 'analytics'
  | 'code'
  | 'documents'
  | 'communications'
  | 'security'
  | 'tools'
  | 'organization'

export interface NeutralIconCategoryMeta {
  readonly id: NeutralIconCategoryId
  readonly labelKey: string
  readonly defaultLabel: string
}

export const NEUTRAL_ICON_CATEGORIES: readonly NeutralIconCategoryMeta[] = [
  { id: 'work', labelKey: 'emoji_picker.categories.work', defaultLabel: 'Work' },
  { id: 'analytics', labelKey: 'emoji_picker.categories.analytics', defaultLabel: 'Analytics' },
  { id: 'code', labelKey: 'emoji_picker.categories.code', defaultLabel: 'Code' },
  { id: 'documents', labelKey: 'emoji_picker.categories.documents', defaultLabel: 'Documents' },
  { id: 'communications', labelKey: 'emoji_picker.categories.communications', defaultLabel: 'Communications' },
  { id: 'security', labelKey: 'emoji_picker.categories.security', defaultLabel: 'Security' },
  { id: 'tools', labelKey: 'emoji_picker.categories.tools', defaultLabel: 'Tools' },
  { id: 'organization', labelKey: 'emoji_picker.categories.organization', defaultLabel: 'Organization' }
]

export interface NeutralIconCatalogItem {
  readonly slug: string
  readonly token: `iconoir:${string}`
  readonly category: NeutralIconCategoryId
  readonly label: string
  readonly keywords: readonly string[]
}

const item = (
  slug: string,
  category: NeutralIconCategoryId,
  label: string,
  keywords: readonly string[]
): NeutralIconCatalogItem => ({
  slug,
  token: `${ICONOIR_AVATAR_PREFIX}${slug}`,
  category,
  label,
  keywords
})

/** Curated 72 monochrome linear Iconoir icons across 8 enterprise categories. */
export const NEUTRAL_ICON_CATALOG: readonly NeutralIconCatalogItem[] = [
  // Work (9)
  item('suitcase', 'work', 'Briefcase', ['работа', 'портфель', 'бизнес', 'work', 'briefcase', 'business']),
  item('desk', 'work', 'Workspace', ['работа', 'стол', 'офис', 'workspace', 'desk', 'office']),
  item('calendar', 'work', 'Calendar', ['календарь', 'расписание', 'дата', 'calendar', 'schedule']),
  item('clock', 'work', 'Time', ['время', 'часы', 'таймер', 'clock', 'time']),
  item('clipboard-check', 'work', 'Checklist', ['задачи', 'чек-лист', 'проверка', 'checklist', 'tasks']),
  item('task-list', 'work', 'Task List', ['список', 'задачи', 'план', 'task', 'list']),
  item('presentation', 'work', 'Presentation', ['презентация', 'отчёт', 'слайды', 'presentation', 'deck']),
  item('building', 'work', 'Company', ['компания', 'офис', 'здание', 'building', 'company']),
  item('wallet', 'work', 'Finance', ['финансы', 'бюджет', 'счёт', 'wallet', 'finance', 'budget']),

  // Analytics (9)
  item('graph-up', 'analytics', 'Growth Chart', ['аналитика', 'график', 'рост', 'analytics', 'graph', 'chart']),
  item('stats-report', 'analytics', 'Stats Report', ['статистика', 'отчёт', 'метрики', 'stats', 'report']),
  item('candlestick-chart', 'analytics', 'Market Chart', ['биржа', 'свечи', 'график', 'candlestick', 'chart']),
  item('stats-up-square', 'analytics', 'KPI Trend', ['kpi', 'тренд', 'рост', 'trend', 'metrics']),
  item('reports', 'analytics', 'Reports', ['отчёты', 'диаграмма', 'reports', 'bar']),
  item('table', 'analytics', 'Table', ['таблица', 'данные', 'excel', 'table', 'data']),
  item('dashboard', 'analytics', 'Dashboard', ['дашборд', 'панель', 'мониторинг', 'dashboard', 'monitor']),
  item('activity', 'analytics', 'Activity', ['активность', 'пульс', 'монитор', 'activity', 'pulse']),
  item('sigma-function', 'analytics', 'Formula', ['формула', 'математика', 'сумма', 'sigma', 'math', 'formula']),

  // Code (9)
  item('code', 'code', 'Code', ['код', 'разработка', 'программирование', 'code', 'dev']),
  item('terminal', 'code', 'Terminal', ['терминал', 'консоль', 'cli', 'terminal', 'shell']),
  item('git-branch', 'code', 'Git Branch', ['ветка', 'гит', 'репозиторий', 'git', 'branch']),
  item('git-commit', 'code', 'Git Commit', ['коммит', 'история', 'git', 'commit']),
  item('cpu', 'code', 'Processor', ['процессор', 'модель', 'вычисления', 'cpu', 'compute', 'ai']),
  item('database', 'code', 'Database', ['база данных', 'sql', 'хранилище', 'database', 'storage']),
  item('server', 'code', 'Server', ['сервер', 'инфраструктура', 'хост', 'server', 'infra']),
  item('bug', 'code', 'Debug', ['баг', 'отладка', 'ошибка', 'bug', 'debug']),
  item('code-brackets', 'code', 'Brackets', ['синтаксис', 'json', 'скобки', 'brackets', 'json']),

  // Documents (9)
  item('page', 'documents', 'Document', ['документ', 'файл', 'страница', 'page', 'document']),
  item('open-book', 'documents', 'Knowledge Base', ['книга', 'справочник', 'база знаний', 'book', 'docs']),
  item('book-stack', 'documents', 'Library', ['библиотека', 'архив', 'книги', 'library', 'books']),
  item('folder', 'documents', 'Folder', ['папка', 'каталог', 'директория', 'folder', 'directory']),
  item('archive', 'documents', 'Archive', ['архив', 'коробка', 'хранение', 'archive', 'box']),
  item('notes', 'documents', 'Notes', ['заметки', 'текст', 'записи', 'notes', 'memo']),
  item('edit-pencil', 'documents', 'Draft', ['редактор', 'черновик', 'текст', 'edit', 'pencil', 'write']),
  item('journal-page', 'documents', 'Journal', ['журнал', 'статья', 'отчёт', 'journal', 'article']),
  item('attachment', 'documents', 'Attachment', ['вложение', 'скрепка', 'файл', 'attachment', 'clip']),

  // Communications (9)
  item('chat-bubble', 'communications', 'Chat', ['чат', 'диалог', 'сообщение', 'chat', 'bubble']),
  item('message-text', 'communications', 'Message', ['сообщение', 'переписка', 'текст', 'message', 'text']),
  item('mail', 'communications', 'Mail', ['почта', 'письмо', 'email', 'mail']),
  item('send-diagonal', 'communications', 'Send', ['отправка', 'рассылка', 'запрос', 'send', 'dispatch']),
  item('phone', 'communications', 'Call', ['звонок', 'телефон', 'поддержка', 'phone', 'call']),
  item('globe', 'communications', 'Web', ['веб', 'интернет', 'глобус', 'globe', 'web']),
  item('share-android', 'communications', 'Share', ['поделиться', 'связь', 'сеть', 'share', 'connect']),
  item('at-sign', 'communications', 'Mention', ['упоминание', 'контакт', 'адрес', 'mention', 'at']),
  item('rss-feed', 'communications', 'Feed', ['лента', 'новости', 'подписка', 'feed', 'rss']),

  // Security (9)
  item('shield', 'security', 'Shield', ['защита', 'щит', 'безопасность', 'shield', 'security']),
  item('shield-check', 'security', 'Verified Shield', ['проверено', 'защита', 'аудит', 'verified', 'audit']),
  item('lock', 'security', 'Lock', ['замок', 'доступ', 'приватность', 'lock', 'private']),
  item('key', 'security', 'Key', ['ключ', 'токен', 'доступ', 'key', 'token', 'auth']),
  item('eye', 'security', 'Review', ['просмотр', 'наблюдение', 'аудит', 'eye', 'inspect']),
  item('fingerprint', 'security', 'Identity', ['идентификация', 'биометрия', 'доступ', 'fingerprint', 'identity']),
  item('privacy-policy', 'security', 'Policy', ['политика', 'регламент', 'правила', 'policy', 'compliance']),
  item('badge-check', 'security', 'Approved', ['одобрено', 'статус', 'значок', 'approved', 'badge']),
  item('warning-triangle', 'security', 'Alert', ['предупреждение', 'риск', 'инцидент', 'alert', 'warning']),

  // Tools (9)
  item('wrench', 'tools', 'Wrench', ['инструмент', 'ремонт', 'настройка', 'wrench', 'tool']),
  item('settings', 'tools', 'Settings', ['настройки', 'параметры', 'шестерёнка', 'settings', 'gear']),
  item('filter', 'tools', 'Filter', ['фильтр', 'сортировка', 'отбор', 'filter', 'sort']),
  item('search', 'tools', 'Search', ['поиск', 'исследование', 'анализ', 'search', 'lookup']),
  item('compass', 'tools', 'Compass', ['навигация', 'компас', 'маршрут', 'compass', 'explore']),
  item('flash', 'tools', 'Automation', ['быстро', 'автоматизация', 'триггер', 'flash', 'automation']),
  item('sparks', 'tools', 'Assistant', ['ассистент', 'интеллект', 'era', 'sparks', 'assistant']),
  item('magic-wand', 'tools', 'Refine', ['улучшение', 'генерация', 'мастер', 'wand', 'refine']),
  item('settings-profiles', 'tools', 'Profiles', ['профили', 'конфиг', 'регуляторы', 'profiles', 'sliders']),

  // Organization (9)
  item('group', 'organization', 'Team', ['команда', 'группа', 'отдел', 'team', 'group']),
  item('user', 'organization', 'Member', ['пользователь', 'сотрудник', 'профиль', 'user', 'member']),
  item('community', 'organization', 'Department', ['сообщество', 'подразделение', 'отдел', 'community', 'org']),
  item('network', 'organization', 'Hierarchy', ['структура', 'схема', 'иерархия', 'network', 'orgchart']),
  item('kanban-board', 'organization', 'Board', ['канбан', 'доска', 'процесс', 'kanban', 'board']),
  item('box', 'organization', 'Module', ['модуль', 'блок', 'пакет', 'box', 'module']),
  item('grid-plus', 'organization', 'Workspace Grid', ['сетка', 'каталог', 'разделы', 'grid', 'catalog']),
  item('pin', 'organization', 'Pinned', ['закреплено', 'важное', 'пин', 'pin', 'important']),
  item('bookmark', 'organization', 'Bookmark', ['закладка', 'избранное', 'метка', 'bookmark', 'saved'])
]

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
