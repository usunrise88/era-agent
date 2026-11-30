import type { DialogistBlock, DialogistCard, DialogistRow, DialogistTitles, DialogistUnit } from './card'
import { compact, type Payload, record, records } from './read'

export type CardBody = Pick<DialogistCard, 'blocks' | 'period' | 'subject' | 'total'>

/** Prism's own names for what a query can ask about, read from its catalog. */
export interface PrismTitles {
  names: Record<string, DialogistTitles>
  values: Record<string, Record<string, DialogistTitles>>
}

/** Returns undefined when the payload is not the shape the view expects, so the generic view takes over. */
export type ViewBuilder = (payload: unknown, args: Payload | undefined, titles?: PrismTitles) => CardBody | undefined

export const EMPTY: DialogistBlock = { type: 'message', message: 'empty' }

/** A list answered either bare or under a key; `total` is what the server says exists, not what it sent. */
export function listOf(payload: unknown, key: string): { entries: Payload[]; total: number } | undefined {
  const entries = records(Array.isArray(payload) ? payload : record(payload)?.[key])
  if (!entries) return undefined
  const total = record(payload)?.total
  return { entries, total: typeof total === 'number' ? total : entries.length }
}

export function rowList(
  list: { entries: Payload[]; total: number } | undefined,
  unit: DialogistUnit,
  toRow: (entry: Payload) => DialogistRow | undefined
): CardBody | undefined {
  if (!list) return undefined
  if (!list.entries.length) return { blocks: [EMPTY], total: { unit, value: list.total } }
  const rows = compact(list.entries.map(toRow))
  // Entries without a single readable name are not this shape.
  if (!rows.length) return undefined
  const more = list.total - rows.length
  return { blocks: [{ type: 'rows', rows, ...(more > 0 && { more }) }], total: { unit, value: list.total } }
}
