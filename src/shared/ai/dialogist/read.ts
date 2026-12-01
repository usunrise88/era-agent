import { isSafeExternalUrl } from '@shared/utils/externalUrlSafety'

import type {
  DialogistBlock,
  DialogistFact,
  DialogistField,
  DialogistRow,
  DialogistTitles,
  DialogistUnit
} from './card'

/** Tolerant readers: the products own these payloads, so a missing or renamed field is simply not shown. */

export type Payload = Record<string, unknown>

export function record(value: unknown): Payload | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Payload) : undefined
}

export function records(value: unknown): Payload[] | undefined {
  if (!Array.isArray(value)) return undefined
  return compact(value.map(record))
}

export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
/** A bare machine identifier: a UUID, a long hex digest, or a long prefixed key. */
const OPAQUE_ID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24,}|(?:[a-z]{1,8}[_-])?(?=[A-Za-z]*\d)[A-Za-z0-9]{20,})$/i

export function isOpaqueId(value: string): boolean {
  return OPAQUE_ID.test(value.trim())
}

export function clip(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`
}

/** Text a person may read: never a bare id, and ids quoted inside a sentence are elided. */
export function text(value: unknown, max = 200): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed || isOpaqueId(trimmed)) return undefined
  return clip(trimmed.replace(UUID, '…'), max)
}

export function href(value: unknown): string | undefined {
  return typeof value === 'string' && isSafeExternalUrl(value) && /^https?:/i.test(value) ? value : undefined
}

/** A readable name for a source that only has an address: the file name, or host and path. */
export function addressLabel(value: unknown): string | undefined {
  const link = href(value)
  if (!link) return text(value)
  const url = new URL(link)
  return text(`${url.hostname}${url.pathname === '/' ? '' : url.pathname}`)
}

export function fact(value: unknown, label?: DialogistField, max?: number): DialogistFact | undefined {
  const content = text(value, max)
  return content ? { kind: 'text', text: content, ...(label && { label }) } : undefined
}

export function dateFact(value: unknown, label?: DialogistField, dayOnly?: boolean): DialogistFact | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return undefined
  return { kind: 'date', value, ...(dayOnly && { dayOnly }), ...(label && { label }) }
}

export function titlesOf(value: unknown): DialogistTitles | undefined {
  const ru = text(record(value)?.ru)
  const en = text(record(value)?.en)
  return ru && en ? { ru, en } : undefined
}

/** A text a product keeps per language, sometimes in one of them only, or as a plain string. */
export function localized(value: unknown, label?: DialogistField, max?: number): DialogistFact | undefined {
  const object = record(value)
  if (!object) return fact(value, label, max)
  const ru = text(object.ru, max)
  const en = text(object.en, max)
  const any = en ?? ru
  if (!any) return undefined
  return { kind: 'text', text: any, titles: { ru: ru ?? any, en: en ?? any }, ...(label && { label }) }
}

export function termFact(
  group: Extract<DialogistFact, { kind: 'term' }>['group'],
  value: unknown
): DialogistFact | undefined {
  const content = text(value, 40)
  return content ? { kind: 'term', group, value: content } : undefined
}

export function numberFact(value: unknown, label?: DialogistField): DialogistFact | undefined {
  const number = num(value)
  return number === undefined ? undefined : { kind: 'number', value: number, ...(label && { label }) }
}

export function countFact(value: unknown, unit: DialogistUnit): DialogistFact | undefined {
  const number = num(value)
  return number === undefined ? undefined : { kind: 'count', unit, value: number }
}

/** A version number, or the word `draft` where a robot stands on no frozen version. */
export function versionFact(value: unknown, label?: DialogistField): DialogistFact | undefined {
  if (value === 'draft') return { kind: 'term', group: 'status', value, ...(label && { label }) }
  const content = typeof value === 'number' ? String(value) : text(value, 24)
  return content ? { kind: 'version', value: content.replace(/^v/i, ''), ...(label && { label }) } : undefined
}

export function compact<T>(items: ReadonlyArray<T | undefined | null | false>): T[] {
  return items.filter((item): item is T => !!item)
}

export function labeled(field: DialogistField, value: DialogistFact | undefined) {
  return value && { label: { field }, value }
}

/** A block of the named values that are there; none when no value is. */
export function fields(items: ReadonlyArray<ReturnType<typeof labeled>>): DialogistBlock[] {
  const present = compact(items)
  return present.length ? [{ type: 'fields', items: present }] : []
}

export function row(
  title: DialogistFact | undefined,
  rest: Omit<DialogistRow, 'title'> = {}
): DialogistRow | undefined {
  if (!title) return undefined
  const { facts, ...others } = rest
  return {
    title,
    ...(facts?.length && { facts }),
    ...Object.fromEntries(Object.entries(others).filter(([, value]) => value !== undefined))
  }
}
