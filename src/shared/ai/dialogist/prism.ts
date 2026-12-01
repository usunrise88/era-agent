import type { DialogistBlock, DialogistFact, DialogistLabel } from './card'
import { productPath } from './links'
import {
  compact,
  dateFact,
  fields,
  labeled,
  localized,
  num,
  numberFact,
  type Payload,
  record,
  records,
  row,
  termFact,
  text,
  titlesOf
} from './read'
import { type PrismTitles, rowList, type ViewBuilder } from './views'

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
  if (!body || !columns?.length || !rows?.length) return undefined
  const isMeasure = (column: Payload) => column.role === 'measure' || column.role === 'compare'
  // A period with no data still answers its slices, with nothing in any measure.
  if (columns.some(isMeasure) && rows.every((values) => columns.every((c, i) => !isMeasure(c) || values[i] == null)))
    return undefined
  const span = record(body.time)
  const period =
    typeof span?.from === 'string' && typeof span.to === 'string' ? { from: span.from, to: span.to } : undefined
  // One row of measures alone reads as figures; anything sliced by time or a dimension reads as a table.
  const measuresOnly = columns.every(isMeasure)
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
  const active = num(body?.active)
  const robots = record(body?.robots)
  const busy = robots && Object.keys(robots).length
  if (!body || active === undefined || (!active && !busy)) return undefined
  return {
    path: '/live',
    blocks: [
      {
        type: 'stats',
        items: compact([labeled('active_conversations', numberFact(active)), labeled('busy_robots', numberFact(busy))])
      }
    ]
  }
}

const dashboardPath = (id: unknown) => productPath('dashboards', id)

const dashboards: ViewBuilder = (payload) => {
  const entries = records(record(payload)?.dashboards)
  return rowList(
    entries && { entries, total: entries.length },
    'items',
    (entry) => {
      const description = localized(entry.description, undefined, 160)
      return row(localized(entry.title), {
        path: dashboardPath(entry.id),
        facts: compact([description])
      })
    },
    '/dashboards'
  )
}

/** A dashboard's document: its name, what it is for, and what it draws. */
function dashboardBlocks(document: Payload | undefined): DialogistBlock[] {
  const widgets = compact((records(document?.widgets) ?? []).map((widget) => row(localized(widget.title))))
  return [
    ...fields([
      labeled('name', localized(document?.title)),
      labeled('description', localized(document?.description, undefined, 300))
    ]),
    ...(widgets.length ? [{ type: 'rows' as const, rows: widgets }] : [])
  ]
}

const dashboard: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const blocks = dashboardBlocks(record(body?.document))
  if (!body || !blocks.length) return undefined
  return { path: dashboardPath(body.id ?? args?.dashboard), blocks }
}

/** Saving answers an id and a version only: what was made is what the call sent. */
const createdDashboard: ViewBuilder = (payload, args) => {
  const path = dashboardPath(record(payload)?.id)
  // Without the arguments there is no telling a new dashboard from a saved one.
  const document = record(args?.document)
  if (!path || !document) return undefined
  return {
    path,
    blocks: fields([
      labeled('name', localized(document?.title)),
      labeled('description', localized(document?.description, undefined, 300))
    ])
  }
}

/** What the organization's conversations used in a period. */
const usage: ViewBuilder = (payload) => {
  const body = record(payload)
  const tokens = record(body?.tokens)
  const models = records(body?.models) ?? []
  if (!body || !tokens || (!num(body.conversations) && !models.length)) return undefined
  const minutes = num(body.minutes)
  const rows = models.map((model) => [
    { kind: 'text' as const, text: text(model.model, 80) ?? '—' },
    { kind: 'text' as const, text: text(model.role, 40) ?? '—' },
    numberFact(model.calls) ?? MISSING,
    numberFact(model.tokens_prompt) ?? MISSING,
    numberFact(model.tokens_completion) ?? MISSING
  ])
  const { since, until } = body
  return {
    path: '/usage',
    ...(typeof since === 'string' && typeof until === 'string' && { period: { from: since, to: until } }),
    blocks: [
      {
        type: 'stats',
        items: compact([
          labeled('dialogs', numberFact(body.conversations)),
          labeled('minutes', numberFact(minutes === undefined ? undefined : Math.round(minutes))),
          labeled('tokens_in', numberFact(tokens.prompt)),
          labeled('tokens_out', numberFact(tokens.completion)),
          labeled('tool_calls', numberFact(body.tool_calls))
        ])
      },
      ...(rows.length
        ? [
            {
              type: 'table' as const,
              columns: (['model', 'role', 'requests', 'tokens_in', 'tokens_out'] as const).map((field) => ({ field })),
              rows
            }
          ]
        : [])
    ]
  }
}

/** A conversation as the journal keeps it: no texts. Its robot is an id, named only by the catalog. */
const conversation: ViewBuilder = (payload, args, titles) => {
  const body = record(payload)
  const head = record(body?.conversation)
  const status = text(head?.status, 40)
  if (!head || !status) return undefined
  const evaluation = record(body?.evaluation)
  const robot = titles?.values['conversation.robot']?.[String(head.robot)]
  const duration = num(head.duration_ms)
  const done = num(evaluation?.goals_done)
  const total = num(evaluation?.goals_total)
  return {
    path: productPath('conversations', head.conv ?? args?.conversation),
    blocks: fields([
      labeled('robot', robot && { kind: 'text', text: robot.en, titles: robot }),
      // An `active` conversation is going on, and `ended` is the journal's word for completed.
      labeled('status', { kind: 'term', group: 'status', value: status === 'active' ? 'live' : status }),
      labeled('started', dateFact(head.started_at)),
      labeled('duration', duration === undefined ? undefined : { kind: 'duration', seconds: duration / 1000 }),
      labeled('direction', termFact('direction', head.direction)),
      labeled('turns', numberFact(head.turns)),
      labeled('ended_by', termFact('side', head.end_side)),
      labeled('outcome', termFact('outcome', evaluation?.outcome)),
      labeled('score', numberFact(evaluation?.score)),
      labeled('goals', total ? { kind: 'text', text: `${done ?? 0} / ${total}` } : undefined),
      labeled('sentiment', termFact('sentiment', evaluation?.sentiment))
    ])
  }
}

export const prismViews = { conversation, createdDashboard, dashboard, dashboards, live, statistics, usage }
