import type { DialogistBlock, DialogistFact, DialogistLabel } from './card'
import { compact, labeled, num, numberFact, type Payload, record, records, text, titlesOf } from './read'
import { EMPTY, type PrismTitles, type ViewBuilder } from './views'

const MAX_COLUMNS = 8
const SECONDS_PER_UNIT: Record<string, number> = { ms: 0.001, s: 1, min: 60 }
const MISSING: DialogistFact = { kind: 'text', text: '—' }

/** The names a catalog answer gives to measures, dimensions, their values and a tenant's robots. */
export function readPrismTitles(catalog: unknown): PrismTitles {
  const titles: PrismTitles = { names: {}, values: {} }
  const body = record(catalog)
  const named = (entry: Payload) => {
    const name = text(entry.name, 80)
    const title = titlesOf(entry.title)
    if (!name) return
    if (title) titles.names[name] = title
    for (const [value, valueTitle] of Object.entries(record(entry.value_titles) ?? {})) {
      // The robot slice is keyed by id and named by the tenant's own robot names.
      const readable = titlesOf(valueTitle) ?? sameInBoth(text(valueTitle))
      if (readable) (titles.values[name] ??= {})[value] = readable
    }
  }
  records(record(body?.time)?.dimensions)?.forEach(named)
  for (const entity of records(body?.entities) ?? []) {
    for (const key of ['dimensions', 'measures', 'values', 'fields']) records(entity[key])?.forEach(named)
  }
  return titles
}

const sameInBoth = (value: string | undefined) => (value ? { ru: value, en: value } : undefined)

/** Without the catalog a column is read from its model name (`conversation.count`). */
function columnLabel(column: Payload, titles: PrismTitles | undefined): DialogistLabel {
  if (column.role === 'time') return { field: 'time' }
  const previous = column.role === 'compare'
  const name = text(previous ? column.of : column.name, 80) ?? text(column.name, 80) ?? '—'
  const title = titles?.names[name]
  const words = name.replace(/[._]+/g, ' ')
  const readable = words.charAt(0).toUpperCase() + words.slice(1)
  return { ...(previous && { field: 'previous' as const }), text: readable, ...(title && { titles: title }) }
}

/** Prism sends percentages already multiplied by 100, and durations in the measure's own unit. */
function cell(value: unknown, column: Payload, titles: PrismTitles | undefined): DialogistFact {
  const named = titles?.values[String(column.name)]?.[String(value)]
  if (named) return { kind: 'text', text: named.en, titles: named }
  const number = num(value)
  if (number === undefined) {
    if (column.role === 'time' && typeof value === 'string') return { kind: 'date', value }
    const content = text(value, 120)
    return content ? { kind: 'text', text: content } : MISSING
  }
  const unit = String(column.unit)
  if (unit === 'percent') return { kind: 'percent', value: number }
  const seconds = SECONDS_PER_UNIT[unit]
  if (seconds) return { kind: 'duration', seconds: number * seconds }
  return { kind: 'number', value: number }
}

const statistics: ViewBuilder = (payload, _args, titles) => {
  const body = record(payload)
  const columns = records(body?.columns)?.slice(0, MAX_COLUMNS)
  const rows = Array.isArray(body?.rows) ? body.rows.filter(Array.isArray) : undefined
  if (!body || !columns?.length || !rows) return undefined
  const span = record(body.time)
  const period =
    typeof span?.from === 'string' && typeof span.to === 'string' ? { from: span.from, to: span.to } : undefined
  if (!rows.length) return { ...(period && { period }), blocks: [EMPTY] }
  // One row of measures alone reads as figures; anything sliced by time or a dimension reads as a table.
  const measuresOnly = columns.every((column) => column.role === 'measure' || column.role === 'compare')
  const labels = columns.map((column) => columnLabel(column, titles))
  const block: DialogistBlock =
    rows.length === 1 && measuresOnly
      ? {
          type: 'stats',
          items: columns.map((column, index) => ({ label: labels[index], value: cell(rows[0][index], column, titles) }))
        }
      : {
          type: 'table',
          columns: labels,
          rows: rows.map((values) => columns.map((column, index) => cell(values[index], column, titles))),
          ...(body.truncated === true && { more: 0 })
        }
  return { ...(period && { period }), blocks: [block] }
}

/** The live counters: robots are keyed by id, so only how many are busy is shown. */
const live: ViewBuilder = (payload) => {
  const body = record(payload)
  const active = numberFact(body?.active)
  if (!body || !active) return undefined
  const robots = record(body.robots)
  return {
    blocks: [
      {
        type: 'stats',
        items: compact([
          labeled('active_conversations', active),
          labeled('busy_robots', numberFact(robots && Object.keys(robots).length))
        ])
      }
    ]
  }
}

export const prismViews = { live, statistics }
