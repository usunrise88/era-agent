import { CheckCircle2, CircleAlert, CircleDashed, Link2 } from 'lucide-react'
import type { FC } from 'react'
import { useMemo } from 'react'

import { cn } from '@renderer/utils/style'

/**
 * Dialogist MCP returns product-shaped JSON: knowledge bases, sources, search passages,
 * RAG answers, Forge entities. Rendering that as a highlighted JSON blob makes the reader
 * parse it themselves, so a few shapes get a real card and everything else falls back to a
 * compact key/value summary.
 *
 * Parsing is intentionally tolerant: the server owns the payload, and a field rename must
 * degrade to the summary instead of throwing inside a message.
 */

const DIALOGIST_TOOL_PREFIXES = ['atlas_', 'forge_', 'polygon_', 'secondchain_', 'prism_', 'dialogist_'] as const

export function isDialogistToolName(name: string | undefined): boolean {
  if (!name) return false
  return DIALOGIST_TOOL_PREFIXES.some((prefix) => name.startsWith(prefix))
}

export interface DialogistCardData {
  kind: 'answer' | 'collection' | 'record'
  title?: string
  answer?: string
  citations?: Array<{ label: string; url: string | undefined }>
  rows?: Array<{ id: string; title: string; meta?: string; state?: string }>
  fields?: Array<{ key: string; value: string }>
}

function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

function firstString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = textOf(record[key])
    if (value) return value
  }
  return undefined
}

function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null
}

function detectionArray(payload: Record<string, unknown>): unknown[] | null {
  for (const key of ['items', 'data', 'results', 'passages', 'sources', 'knowledge_bases', 'jobs', 'tools']) {
    const list = asArray(payload[key])
    if (list) return list
  }
  return null
}

function rowOf(entry: unknown): { id: string; title: string; meta?: string; state?: string } | null {
  if (!entry || typeof entry !== 'object') return null
  const record = entry as Record<string, unknown>
  const id = firstString(record, ['id', 'kb_id', 'source_id', 'job_id', 'slug', 'name'])
  const title = firstString(record, ['name', 'title', 'url', 'query', 'label', 'slug'])
  if (!id && !title) return null

  const metaParts = [
    firstString(record, ['kind', 'type', 'category']),
    textOf(record['size']) ?? textOf(record['count']) ?? textOf(record['chunks']),
    textOf(record['score']) ? `${textOf(record['score'])}` : undefined
  ].filter(Boolean)

  return {
    id: id ?? title ?? '',
    title: title ?? id ?? '',
    meta: metaParts.length > 0 ? metaParts.join(' · ') : undefined,
    state: firstString(record, ['state', 'status', 'indexing_state'])
  }
}

export function parseDialogistCard(payload: unknown): DialogistCardData | null {
  if (Array.isArray(payload)) {
    const rows = payload.map(rowOf).filter((row): row is NonNullable<typeof row> => row !== null)
    return rows.length > 0 ? { kind: 'collection', rows } : null
  }
  if (!payload || typeof payload !== 'object') return null

  const record = payload as Record<string, unknown>
  const answer = firstString(record, ['answer', 'text', 'content', 'summary'])
  const citationsRaw = asArray(record['citations']) ?? asArray(record['reference'])
  if (answer) {
    const citations = (citationsRaw ?? [])
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null
        const source = entry as Record<string, unknown>
        const label = firstString(source, ['title', 'name', 'url', 'source', 'label'])
        return label ? { label, url: firstString(source, ['url', 'link']) } : null
      })
      .filter((citation): citation is { label: string; url: string | undefined } => citation !== null)
    return { kind: 'answer', answer, citations: citations.length > 0 ? citations : undefined }
  }

  const list = detectionArray(record)
  if (list) {
    const rows = list.map(rowOf).filter((row): row is NonNullable<typeof row> => row !== null)
    if (rows.length > 0) return { kind: 'collection', title: firstString(record, ['name', 'title']), rows }
  }

  const fields = Object.entries(record)
    .map(([key, value]) => {
      const text = textOf(value)
      return text ? { key, value: text } : null
    })
    .filter((field): field is { key: string; value: string } => field !== null)
    .slice(0, 8)

  if (fields.length === 0) return null
  return { kind: 'record', title: firstString(record, ['name', 'title', 'id']), fields }
}

function stateTone(state: string | undefined): 'ok' | 'warn' | 'idle' {
  const normalized = state?.toLowerCase() ?? ''
  if (/(ready|active|done|indexed|complete|succeeded)/.test(normalized)) return 'ok'
  if (/(fail|error|blocked|revoked)/.test(normalized)) return 'warn'
  return 'idle'
}

const StateIcon: FC<{ tone: 'ok' | 'warn' | 'idle' }> = ({ tone }) => {
  if (tone === 'ok') return <CheckCircle2 aria-hidden className="size-3.5 text-success" />
  if (tone === 'warn') return <CircleAlert aria-hidden className="size-3.5 text-warning" />
  return <CircleDashed aria-hidden className="size-3.5 text-muted-foreground" />
}

export interface DialogistResultCardProps {
  data: DialogistCardData
  className?: string
}

/** Card shell shared by the three shapes. */
export const DialogistResultCard: FC<DialogistResultCardProps> = ({ data, className }) => {
  const content = useMemo(() => {
    if (data.kind === 'answer' && data.answer) {
      return (
        <div className="flex flex-col gap-2">
          <p className="m-0 whitespace-pre-wrap text-foreground text-sm leading-relaxed">{data.answer}</p>
          {data.citations ? (
            <div className="flex flex-wrap gap-1.5">
              {data.citations.map((citation, index) => (
                <span
                  key={`${citation.label}-${index}`}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-accent/60 px-2 py-0.5 text-muted-foreground text-xs">
                  <Link2 aria-hidden className="size-3 shrink-0" />
                  <span className="truncate">{citation.label}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      )
    }

    if (data.kind === 'collection' && data.rows) {
      return (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {data.rows.map((row) => (
            <li
              key={row.id}
              className="flex items-center justify-between gap-3 rounded-md border border-border-subtle bg-card px-2.5 py-1.5">
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-foreground text-sm">{row.title}</span>
                {row.meta ? <span className="truncate text-muted-foreground text-xs">{row.meta}</span> : null}
              </span>
              {row.state ? (
                <span className="flex shrink-0 items-center gap-1 text-muted-foreground text-xs">
                  <StateIcon tone={stateTone(row.state)} />
                  {row.state}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )
    }

    return (
      <dl className="m-0 grid grid-cols-[minmax(0,auto)_1fr] gap-x-3 gap-y-1 text-sm">
        {data.fields?.map((field) => (
          <div key={field.key} className="col-span-2 grid grid-cols-subgrid">
            <dt className="m-0 truncate text-muted-foreground">{field.key}</dt>
            <dd className="m-0 truncate text-foreground">{field.value}</dd>
          </div>
        ))}
      </dl>
    )
  }, [data])

  return (
    <div
      data-testid="dialogist-result-card"
      data-kind={data.kind}
      className={cn('mt-2 flex flex-col gap-2 rounded-lg border border-border bg-card/60 p-3', className)}>
      {data.title && data.kind !== 'answer' ? (
        <span className="font-medium text-[13px] text-foreground">{data.title}</span>
      ) : null}
      {content}
    </div>
  )
}

export default DialogistResultCard
