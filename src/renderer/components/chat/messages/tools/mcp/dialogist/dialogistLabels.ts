import type { TFunction } from 'i18next'

import type {
  DialogistCard,
  DialogistFact,
  DialogistField,
  DialogistLabel,
  DialogistTitles,
  DialogistUnit,
  DialogistView
} from '@shared/ai/dialogist'

export const PRODUCT_NAMES = {
  atlas: 'Atlas',
  forge: 'Forge',
  platform: 'Dialogist',
  polygon: 'Polygon',
  prism: 'Prism',
  secondchain: 'SecondChain'
} as const

export const VIEW_KEYS: Record<DialogistView, string> = {
  account: 'message.tools.dialogist.view.account',
  agent: 'message.tools.dialogist.view.agent',
  agent_kinds: 'message.tools.dialogist.view.agent_kinds',
  agents: 'message.tools.dialogist.view.agents',
  answer: 'message.tools.dialogist.view.answer',
  calls: 'message.tools.dialogist.view.calls',
  chunks: 'message.tools.dialogist.view.chunks',
  comparison: 'message.tools.dialogist.view.comparison',
  comparisons: 'message.tools.dialogist.view.comparisons',
  dashboards: 'message.tools.dialogist.view.dashboards',
  endpoints: 'message.tools.dialogist.view.endpoints',
  jobs: 'message.tools.dialogist.view.jobs',
  knowledge_base: 'message.tools.dialogist.view.knowledge_base',
  knowledge_bases: 'message.tools.dialogist.view.knowledge_bases',
  live: 'message.tools.dialogist.view.live',
  models: 'message.tools.dialogist.view.models',
  passages: 'message.tools.dialogist.view.passages',
  prompts: 'message.tools.dialogist.view.prompts',
  result: 'message.tools.dialogist.view.result',
  robot: 'message.tools.dialogist.view.robot',
  robots: 'message.tools.dialogist.view.robots',
  run: 'message.tools.dialogist.view.run',
  run_report: 'message.tools.dialogist.view.run_report',
  runs: 'message.tools.dialogist.view.runs',
  scenarios: 'message.tools.dialogist.view.scenarios',
  secrets: 'message.tools.dialogist.view.secrets',
  session: 'message.tools.dialogist.view.session',
  sessions: 'message.tools.dialogist.view.sessions',
  sources: 'message.tools.dialogist.view.sources',
  statistics: 'message.tools.dialogist.view.statistics',
  suites: 'message.tools.dialogist.view.suites',
  templates: 'message.tools.dialogist.view.templates',
  test_reply: 'message.tools.dialogist.view.test_reply',
  tools: 'message.tools.dialogist.view.tools',
  variables: 'message.tools.dialogist.view.variables',
  version: 'message.tools.dialogist.view.version',
  versions: 'message.tools.dialogist.view.versions',
  voices: 'message.tools.dialogist.view.voices'
}

const FIELD_KEYS: Record<DialogistField, string> = {
  active_conversations: 'message.tools.dialogist.field.active_conversations',
  average_score: 'message.tools.dialogist.field.average_score',
  busy_robots: 'message.tools.dialogist.field.busy_robots',
  caller: 'message.tools.dialogist.field.caller',
  change: 'message.tools.dialogist.field.change',
  chunks: 'message.tools.dialogist.field.chunks',
  comment: 'message.tools.dialogist.field.comment',
  configuration: 'message.tools.dialogist.field.configuration',
  conversation_texts: 'message.tools.dialogist.field.conversation_texts',
  created: 'message.tools.dialogist.field.created',
  description: 'message.tools.dialogist.field.description',
  dialogs: 'message.tools.dialogist.field.dialogs',
  duration: 'message.tools.dialogist.field.duration',
  email: 'message.tools.dialogist.field.email',
  ended_by: 'message.tools.dialogist.field.ended_by',
  error: 'message.tools.dialogist.field.error',
  failed: 'message.tools.dialogist.field.failed',
  goals: 'message.tools.dialogist.field.goals',
  kind: 'message.tools.dialogist.field.kind',
  model: 'message.tools.dialogist.field.model',
  name: 'message.tools.dialogist.field.name',
  organization: 'message.tools.dialogist.field.organization',
  outcome: 'message.tools.dialogist.field.outcome',
  parent: 'message.tools.dialogist.field.parent',
  passed: 'message.tools.dialogist.field.passed',
  previous: 'message.tools.dialogist.field.previous',
  progress: 'message.tools.dialogist.field.progress',
  score: 'message.tools.dialogist.field.score',
  sources: 'message.tools.dialogist.field.sources',
  started: 'message.tools.dialogist.field.started',
  status: 'message.tools.dialogist.field.status',
  suite: 'message.tools.dialogist.field.suite',
  time: 'message.tools.dialogist.field.time',
  type: 'message.tools.dialogist.field.type',
  updated: 'message.tools.dialogist.field.updated',
  user: 'message.tools.dialogist.field.user',
  version: 'message.tools.dialogist.field.version',
  versions: 'message.tools.dialogist.field.versions',
  warnings: 'message.tools.dialogist.field.warnings'
}

const UNIT_KEYS: Record<DialogistUnit, string> = {
  agents: 'message.tools.dialogist.unit.agents',
  calls: 'message.tools.dialogist.unit.calls',
  chunks: 'message.tools.dialogist.unit.chunks',
  dialogs: 'message.tools.dialogist.unit.dialogs',
  items: 'message.tools.dialogist.unit.items',
  jobs: 'message.tools.dialogist.unit.jobs',
  knowledge_bases: 'message.tools.dialogist.unit.knowledge_bases',
  passages: 'message.tools.dialogist.unit.passages',
  robots: 'message.tools.dialogist.unit.robots',
  runs: 'message.tools.dialogist.unit.runs',
  sessions: 'message.tools.dialogist.unit.sessions',
  sources: 'message.tools.dialogist.unit.sources',
  versions: 'message.tools.dialogist.unit.versions'
}

export type StatusTone = 'ok' | 'warn' | 'error' | 'idle'

/** Exact words only: `inactive` and `incomplete` must never read as their opposites. */
const STATUSES: Record<string, [tone: StatusTone, key: string]> = {
  active: ['ok', 'message.tools.dialogist.status.ready'],
  archived: ['idle', 'message.tools.dialogist.status.archived'],
  canceled: ['idle', 'message.tools.dialogist.status.canceled'],
  cancelled: ['idle', 'message.tools.dialogist.status.canceled'],
  completed: ['ok', 'message.tools.dialogist.status.completed'],
  disabled: ['idle', 'message.tools.dialogist.status.disabled'],
  done: ['ok', 'message.tools.dialogist.status.completed'],
  draft: ['idle', 'message.tools.dialogist.status.draft'],
  error: ['error', 'message.tools.dialogist.status.error'],
  fail: ['error', 'message.tools.dialogist.status.not_passed'],
  failed: ['error', 'message.tools.dialogist.status.failed'],
  inactive: ['idle', 'message.tools.dialogist.status.inactive'],
  indexing: ['warn', 'message.tools.dialogist.status.indexing'],
  live: ['warn', 'message.tools.dialogist.status.live'],
  not_connected: ['idle', 'message.tools.dialogist.status.not_connected'],
  pass: ['ok', 'message.tools.dialogist.status.passed'],
  paused: ['warn', 'message.tools.dialogist.status.paused'],
  pending: ['warn', 'message.tools.dialogist.status.pending'],
  processing: ['warn', 'message.tools.dialogist.status.processing'],
  published: ['ok', 'message.tools.dialogist.status.published'],
  queued: ['warn', 'message.tools.dialogist.status.queued'],
  ready: ['ok', 'message.tools.dialogist.status.ready'],
  reconnecting: ['warn', 'message.tools.dialogist.status.reconnecting'],
  running: ['warn', 'message.tools.dialogist.status.running'],
  stale: ['warn', 'message.tools.dialogist.status.stale'],
  succeeded: ['ok', 'message.tools.dialogist.status.completed'],
  synced: ['ok', 'message.tools.dialogist.status.synced'],
  warn: ['warn', 'message.tools.dialogist.status.warning'],
  wip: ['idle', 'message.tools.dialogist.status.wip']
}

const TERM_KEYS: Record<'access' | 'agent_kind' | 'job_type' | 'side' | 'source_type', Record<string, string>> = {
  access: {
    allowed: 'message.tools.dialogist.access.allowed',
    content: 'message.tools.dialogist.field.conversation_texts',
    read: 'message.tools.dialogist.access.read',
    write: 'message.tools.dialogist.access.write'
  },
  agent_kind: {
    autonomous: 'message.tools.dialogist.agent_kind.autonomous',
    classic: 'message.tools.dialogist.agent_kind.classic',
    flow: 'message.tools.dialogist.agent_kind.flow',
    procedures: 'message.tools.dialogist.agent_kind.procedures',
    staged: 'message.tools.dialogist.agent_kind.staged',
    tandem: 'message.tools.dialogist.agent_kind.tandem'
  },
  job_type: {
    cleanup: 'message.tools.dialogist.job.cleanup',
    crawl: 'message.tools.dialogist.job.crawl',
    graph: 'message.tools.dialogist.job.graph',
    hype: 'message.tools.dialogist.job.hype',
    ingest: 'message.tools.dialogist.job.ingest',
    optimize: 'message.tools.dialogist.job.optimize',
    reindex: 'message.tools.dialogist.job.reindex'
  },
  side: {
    agent: 'message.tools.dialogist.side.agent',
    customer: 'message.tools.dialogist.side.customer',
    system: 'message.tools.dialogist.side.system'
  },
  source_type: {
    connector: 'message.tools.dialogist.source.connector',
    crawl: 'message.tools.dialogist.source.crawl',
    file: 'message.tools.dialogist.source.file',
    git_repo: 'message.tools.dialogist.source.git_repo',
    manual: 'message.tools.dialogist.source.manual',
    sitemap: 'message.tools.dialogist.source.sitemap',
    url: 'message.tools.dialogist.source.url'
  }
}

/** Statistics cards are told apart by what the query asked: totals, a slice, or a run over time. */
export function cardTitle(card: DialogistCard, t: TFunction, language: string): string {
  const block = card.view === 'statistics' ? card.blocks[0] : undefined
  if (block?.type === 'stats') return t('message.tools.dialogist.view.statistics_totals')
  if (block?.type === 'table') {
    if (block.columns.some((column) => column.field === 'time'))
      return t('message.tools.dialogist.view.statistics_time')
    const by = block.columns[0] ? formatLabel(block.columns[0], t, language) : ''
    if (by) return t('message.tools.dialogist.view.statistics_by', { by })
  }
  return t(VIEW_KEYS[card.view])
}

export function statusView(value: string, t: TFunction): { tone: StatusTone; text: string } {
  const known = Object.hasOwn(STATUSES, value) ? STATUSES[value] : undefined
  return known ? { tone: known[0], text: t(known[1]) } : { tone: 'idle', text: value }
}

function formatDuration(seconds: number, language: string): string {
  if (seconds < 60) {
    const [value, unit] = seconds < 1 ? [seconds * 1000, 'millisecond'] : [seconds, 'second']
    return new Intl.NumberFormat(language, { style: 'unit', unit, maximumFractionDigits: 1 }).format(value)
  }
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const parts = [...(hours ? [hours] : []), Math.floor((total % 3600) / 60), total % 60]
  return parts.map((part, index) => String(part).padStart(index ? 2 : 1, '0')).join(':')
}

/** The products' own names come in Russian and English; other interface languages read the English one. */
export const pickTitle = (titles: DialogistTitles, language: string) =>
  language.startsWith('ru') ? titles.ru : titles.en

export function formatPeriod({ from, to }: { from: string; to: string }, language: string): string | undefined {
  const start = new Date(from)
  // The end of a period is exclusive: a week ending at midnight reads as ending the day before.
  const end = new Date(new Date(to).getTime() - 1)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return undefined
  const year = end.getFullYear() === new Date().getFullYear() ? undefined : ('numeric' as const)
  return new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', year }).formatRange(start, end)
}

function formatDate(value: string, language: string, dayOnly = false): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  // This year goes without saying; another one is named.
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : ('numeric' as const)
  const day: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year }
  // A bare day carries no time, and parses as UTC: keep it on the day it names.
  if (value.length <= 10) return new Intl.DateTimeFormat(language, { ...day, timeZone: 'UTC' }).format(date)
  if (dayOnly) return new Intl.DateTimeFormat(language, day).format(date)
  return new Intl.DateTimeFormat(language, { ...day, hour: '2-digit', minute: '2-digit' }).format(date)
}

export function formatNumber(value: number, language: string, signed = false): string {
  return new Intl.NumberFormat(language, {
    maximumFractionDigits: 2,
    signDisplay: signed ? 'exceptZero' : 'auto'
  }).format(value)
}

function formatValue(fact: DialogistFact, t: TFunction, language: string): string {
  switch (fact.kind) {
    case 'text':
      return fact.titles ? pickTitle(fact.titles, language) : fact.text
    case 'term': {
      if (fact.group === 'status') return statusView(fact.value, t).text
      const key = TERM_KEYS[fact.group][fact.value]
      return key ? t(key) : fact.value
    }
    case 'count':
      return formatUnit(fact.unit, fact.value, t, language)
    case 'date':
      return formatDate(fact.value, language, fact.dayOnly)
    case 'duration':
      return formatDuration(fact.seconds, language)
    case 'number':
      return formatNumber(fact.value, language, fact.signed)
    case 'percent':
      return new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 }).format(fact.value / 100)
    case 'version':
      return t('message.tools.dialogist.version_number', { version: fact.value })
  }
}

export function formatFact(fact: DialogistFact, t: TFunction, language: string): string {
  const value = formatValue(fact, t, language)
  return fact.label ? `${t(FIELD_KEYS[fact.label])}: ${value}` : value
}

/** A fact standing as a row's title: the one that starts with a word is capitalized there. */
export function formatTitle(fact: DialogistFact, t: TFunction, language: string): string {
  if (fact.kind === 'version') return t('message.tools.dialogist.version_title', { version: fact.value })
  return formatFact(fact, t, language)
}

export function formatLabel(label: DialogistLabel, t: TFunction, language: string): string {
  const name = label.titles ? pickTitle(label.titles, language) : label.text
  if (!label.field) return name ?? ''
  const field = t(FIELD_KEYS[label.field])
  return name ? `${field}: ${name}` : field
}

/** `count` picks the plural form; `value` is the same number with the language's digit grouping. */
export function formatUnit(unit: DialogistUnit, count: number, t: TFunction, language: string): string {
  return t(UNIT_KEYS[unit], { count, value: formatNumber(count, language) })
}

export type DialogistErrorKind =
  | 'conflict'
  | 'failed'
  | 'forbidden'
  | 'invalid'
  | 'not_found'
  | 'rate_limited'
  | 'unavailable'

/** By status code first, then by the words any server would use; the exact text stays in the tool block. */
const ERROR_PATTERNS: Array<[DialogistErrorKind, RegExp]> = [
  ['rate_limited', /\b429\b|too many/i],
  ['forbidden', /\b40[13]\b|forbidden|no right|no access|unauthori[sz]ed|permission/i],
  ['not_found', /\b404\b|not found/i],
  ['conflict', /\b409\b|conflict/i],
  ['invalid', /\b4(00|22)\b|invalid/i],
  ['unavailable', /\b50\d\b|unreachable|did not answer|timed? ?out|econn|network|disconnected|not connected/i]
]

export function classifyDialogistError(message: string): DialogistErrorKind {
  return ERROR_PATTERNS.find(([, pattern]) => pattern.test(message))?.[0] ?? 'failed'
}

export const ERROR_KEYS: Record<DialogistErrorKind, { title: string; hint: string }> = {
  conflict: { title: 'message.tools.dialogist.error.conflict', hint: 'message.tools.dialogist.error.conflict_hint' },
  failed: { title: 'message.tools.dialogist.error.failed', hint: 'message.tools.dialogist.error.failed_hint' },
  forbidden: { title: 'message.tools.dialogist.error.forbidden', hint: 'message.tools.dialogist.error.forbidden_hint' },
  invalid: { title: 'message.tools.dialogist.error.invalid', hint: 'message.tools.dialogist.error.invalid_hint' },
  not_found: { title: 'message.tools.dialogist.error.not_found', hint: 'message.tools.dialogist.error.not_found_hint' },
  rate_limited: {
    title: 'message.tools.dialogist.error.rate_limited',
    hint: 'message.tools.dialogist.error.rate_limited_hint'
  },
  unavailable: {
    title: 'message.tools.dialogist.error.unavailable',
    hint: 'message.tools.dialogist.error.unavailable_hint'
  }
}
