import type { DialogistCard, DialogistRow, DialogistTitles, DialogistUnit } from './card'
import { compact, type Payload, record, records } from './read'

export type CardBody = Pick<DialogistCard, 'blocks' | 'path' | 'period' | 'subject' | 'total'>

/** Prism's own names for what a query can ask about, read from its catalog. */
export interface PrismTitles {
  names: Record<string, DialogistTitles>
  values: Record<string, Record<string, DialogistTitles>>
}

/** Returns undefined when the payload is not the shape the view expects, or has nothing to show. */
export type ViewBuilder = (payload: unknown, args: Payload | undefined, titles?: PrismTitles) => CardBody | undefined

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
  toRow: (entry: Payload) => DialogistRow | undefined,
  path?: string
): CardBody | undefined {
  if (!list) return undefined
  // Entries without a single readable name are not this shape.
  const rows = compact(list.entries.map(toRow))
  if (!rows.length) return undefined
  const more = list.total - rows.length
  return {
    ...(path && { path }),
    blocks: [{ type: 'rows', rows, ...(more > 0 && { more }) }],
    total: { unit, value: list.total }
  }
}
