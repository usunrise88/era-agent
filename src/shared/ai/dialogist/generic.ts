import type { DialogistFact, DialogistField, DialogistRow } from './card'
import { compact, dateFact, fact, href, num, type Payload, record, records, row, text } from './read'
import { type CardBody, EMPTY, type ViewBuilder } from './views'

/** The neutral view for every shape without one of its own: names, states and plain values, never ids. */

const TITLE_KEYS = ['name', 'title', 'label', 'display_name', 'code', 'uri', 'url', 'path', 'query']
/** Keys that carry identifiers, keys to things, or a note meant for the model. */
const HIDDEN_KEY = /(^|_)(id|ids|key|token|secret|password|hash|sub|hint)$|^(id|hint|ok|etag|revision)$/i
const KNOWN_FIELDS: Record<string, DialogistField> = {
  comment: 'comment',
  created_at: 'created',
  description: 'description',
  error: 'error',
  error_message: 'error',
  kind: 'kind',
  model: 'model',
  name: 'name',
  outcome: 'outcome',
  progress: 'progress',
  status: 'status',
  type: 'type',
  updated_at: 'updated',
  version: 'version'
}
const MAX_FIELDS = 12

function entryRow(entry: Payload): DialogistRow | undefined {
  const title = TITLE_KEYS.map((key) => fact(entry[key])).find(Boolean)
  const status = text(entry.status, 40) ?? text(entry.state, 40)
  return row(title, {
    facts: compact([fact(entry.description, undefined, 160), dateFact(entry.updated_at ?? entry.created_at)]),
    href: href(entry.url) ?? href(entry.uri),
    status,
    note: text(entry.error_message, 300)
  })
}

function listBody(entries: unknown[], total: unknown): CardBody | undefined {
  if (!entries.length) return { blocks: [EMPTY] }
  const rows = compact(
    entries.map((entry) => {
      const object = record(entry)
      return object ? entryRow(object) : row(fact(entry))
    })
  )
  if (!rows.length) return undefined
  const value = num(total) ?? rows.length
  const more = value - rows.length
  return { total: { unit: 'items', value }, blocks: [{ type: 'rows', rows, ...(more > 0 && { more }) }] }
}

function valueFact(value: unknown): DialogistFact | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? { kind: 'number', value } : undefined
  if (typeof value === 'boolean') return { kind: 'text', text: value ? '✓' : '—' }
  return dateFact(value) ?? fact(value, undefined, 300)
}

function fieldItems(body: Payload) {
  return compact(
    Object.entries(body).map(([key, value]) => {
      if (HIDDEN_KEY.test(key)) return undefined
      const content = valueFact(value)
      if (!content) return undefined
      const field = KNOWN_FIELDS[key]
      return { label: field ? { field } : { text: key.replace(/_/g, ' ') }, value: content }
    })
  ).slice(0, MAX_FIELDS)
}

export const genericView: ViewBuilder = (payload) => {
  if (Array.isArray(payload)) return listBody(payload, undefined)
  if (typeof payload === 'string') {
    const content = text(payload, 4000)
    return content ? { blocks: [{ type: 'quote', text: content }] } : undefined
  }
  const body = record(payload)
  if (!body) return undefined

  // A wrapped list is the common envelope: `{items: [...]}`, `{agents: [...]}`, `{kinds: [...]}`.
  const lists = Object.entries(body).filter(([, value]) => Array.isArray(value))
  const main = lists.find(([, value]) => !!records(value)?.length) ?? (lists.length === 1 ? lists[0] : undefined)
  const list = main && listBody(main[1] as unknown[], body.total)
  const fields = fieldItems(body)
  const subject = text(body.name) ?? text(body.title)
  if (list) return { ...list, ...(subject && { subject }) }
  if (fields.length) return { ...(subject && { subject }), blocks: [{ type: 'fields', items: fields }] }
  return { blocks: [{ type: 'message', message: Object.keys(body).length ? 'done' : 'empty' }] }
}
