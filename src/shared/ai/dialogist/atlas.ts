import type { DialogistPassage, DialogistSource } from './card'
import { productPath } from './links'
import {
  addressLabel,
  compact,
  countFact,
  fact,
  fields,
  href,
  labeled,
  num,
  numberFact,
  type Payload,
  record,
  records,
  row,
  text
} from './read'
import { listOf, rowList, type ViewBuilder } from './views'

const basePath = (id: unknown) => productPath('kb', id)

/** The one base the call was about, else the list of bases. */
function citedPath(entries: Payload[], asked?: unknown): string {
  const ids = Array.isArray(asked) && asked.length ? asked : entries.map((entry) => entry.knowledge_base_id)
  const unique = new Set(ids.filter(Boolean))
  return (unique.size === 1 ? basePath([...unique][0]) : undefined) ?? '/kbs'
}

const answer: ViewBuilder = (payload) => {
  const body = record(payload)
  const reply = text(body?.answer, 8000)
  if (!body || !reply) return undefined
  const cited = records(body.sources) ?? []
  // The answer cites sources by position, so a source without a name keeps its place.
  const sources: DialogistSource[] = cited.map((source) => {
    const link = href(source.uri)
    const snippet = text(source.snippet, 300)
    return {
      title: text(source.title) ?? addressLabel(source.uri) ?? '—',
      ...(link && { href: link }),
      ...(snippet && { snippet })
    }
  })
  return { path: citedPath(cited), blocks: [{ type: 'answer', text: reply, sources }] }
}

function passageOf(chunk: Payload): DialogistPassage | undefined {
  const content = text(chunk.text, 600)
  if (!content) return undefined
  const link = href(chunk.source_url) ?? href(chunk.uri)
  const path = basePath(chunk.knowledge_base_id)
  const title = text(chunk.title) ?? addressLabel(chunk.uri) ?? addressLabel(chunk.source_url)
  const context = compact([text(chunk.section, 120), text(chunk.knowledge_base_name, 120)]).join(' · ')
  return {
    text: content,
    ...(title && { title }),
    ...(link && { href: link }),
    ...(path && { path }),
    ...(context && { context })
  }
}

const search: ViewBuilder = (payload, args) => {
  const results = records(record(payload)?.results)
  const items = compact((results ?? []).map(passageOf))
  if (!results || !items.length) return undefined
  const query = text(args?.query, 80)
  return {
    path: citedPath(results, args?.knowledge_bases),
    ...(query && { subject: query }),
    total: { unit: 'passages', value: items.length },
    blocks: [{ type: 'passages', items }]
  }
}

/** The operator switch wins over the indexing state: a switched-off base answers nothing. */
const baseStatus = (base: Payload) => (base.active === false ? 'disabled' : (text(base.status, 40) ?? 'active'))

const baseRow = (base: Payload) =>
  row(fact(base.name), {
    path: basePath(base.id),
    facts: compact([countFact(base.chunk_count, 'chunks'), fact(base.description)]),
    status: baseStatus(base)
  })

const knowledgeBases: ViewBuilder = (payload) => rowList(listOf(payload, 'items'), 'knowledge_bases', baseRow, '/kbs')

const knowledgeBase: ViewBuilder = (payload, args) => {
  const base = record(payload)
  const name = text(base?.name)
  if (!base || !name) return undefined
  const indexing = record(base.indexing)
  const progress = num(indexing?.progress_pct)
  const errors = compact(
    (records(indexing?.errors) ?? []).map((error) =>
      row(fact(addressLabel(error.uri)), {
        href: href(error.uri),
        status: 'error',
        note: text(error.error_message, 300)
      })
    )
  )
  return {
    subject: name,
    path: basePath(base.id ?? args?.kb),
    blocks: [
      ...fields([
        labeled('status', { kind: 'term', group: 'status', value: baseStatus(base) }),
        labeled('description', fact(base.description, undefined, 300)),
        labeled('sources', numberFact(indexing?.total_sources)),
        labeled('chunks', numberFact(base.chunk_count)),
        labeled('progress', progress !== undefined && progress < 100 ? { kind: 'percent', value: progress } : undefined)
      ]),
      ...(errors.length ? [{ type: 'rows' as const, rows: errors }] : [])
    ]
  }
}

const createdKnowledgeBase: ViewBuilder = (payload) => {
  const base = record(payload)
  const name = text(base?.name)
  if (!base || !name) return undefined
  return {
    subject: name,
    path: basePath(base.id),
    blocks: fields([labeled('description', fact(base.description, undefined, 300))])
  }
}

/** A source has no page of its own: its base's page is the card's, a web address its row's. */
const sources: ViewBuilder = (payload, args) =>
  rowList(
    listOf(payload, 'items'),
    'sources',
    (source) => {
      const type = text(source.type, 40)
      return row(fact(addressLabel(source.uri)), {
        href: href(source.uri),
        facts: compact([
          type ? { kind: 'term', group: 'source_type', value: type } : undefined,
          countFact(source.chunk_count, 'chunks')
        ]),
        status: text(source.status, 40),
        note: text(source.error_message, 300)
      })
    },
    basePath(args?.kb)
  )

export const atlasViews = { answer, createdKnowledgeBase, knowledgeBase, knowledgeBases, search, sources }
