import type { DialogistPassage, DialogistSource } from './card'
import {
  addressLabel,
  compact,
  countFact,
  dateFact,
  fact,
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
import { type CardBody, EMPTY, listOf, rowList, type ViewBuilder } from './views'

const answer: ViewBuilder = (payload) => {
  const body = record(payload)
  const reply = text(body?.answer, 8000)
  if (!body || !reply) return undefined
  // The answer cites sources by position, so a source without a name keeps its place.
  const sources: DialogistSource[] = (records(body.sources) ?? []).map((source) => {
    const link = href(source.uri)
    const snippet = text(source.snippet, 300)
    return {
      title: text(source.title) ?? addressLabel(source.uri) ?? '—',
      ...(link && { href: link }),
      ...(snippet && { snippet })
    }
  })
  return { blocks: [{ type: 'answer', text: reply, sources }] }
}

function passageOf(chunk: Payload): DialogistPassage | undefined {
  const content = text(chunk.text, 600)
  if (!content) return undefined
  const link = href(chunk.source_url) ?? href(chunk.uri)
  const title = text(chunk.title) ?? addressLabel(chunk.uri) ?? addressLabel(chunk.source_url)
  const context = compact([text(chunk.section, 120), text(chunk.knowledge_base_name, 120)]).join(' · ')
  return { text: content, ...(title && { title }), ...(link && { href: link }), ...(context && { context }) }
}

function passageList(entries: Payload[] | undefined, hasMore: boolean): CardBody | undefined {
  if (!entries) return undefined
  const items = compact(entries.map(passageOf))
  const total = { unit: 'passages' as const, value: items.length }
  if (!entries.length) return { blocks: [EMPTY], total }
  return items.length ? { blocks: [{ type: 'passages', items }], ...(!hasMore && { total }) } : undefined
}

const search: ViewBuilder = (payload, args) => {
  const body = passageList(records(record(payload)?.results), false)
  const query = text(args?.query, 80)
  return body && { ...body, ...(query && { subject: query }) }
}

const chunks: ViewBuilder = (payload) =>
  passageList(records(record(payload)?.items), Boolean(record(payload)?.next_offset))

/** The operator switch wins over the indexing state: a switched-off base answers nothing. */
const baseStatus = (base: Payload) => (base.active === false ? 'disabled' : (text(base.status, 40) ?? 'active'))

const baseRow = (base: Payload) =>
  row(fact(base.name), {
    facts: compact([countFact(base.chunk_count, 'chunks'), fact(base.description)]),
    status: baseStatus(base)
  })

const knowledgeBases: ViewBuilder = (payload) => {
  const body = record(payload)
  if (body?.connected === false) return { blocks: [{ type: 'message', message: 'not_connected' }] }
  return rowList(listOf(body?.bases ?? payload, 'items'), 'knowledge_bases', baseRow)
}

const knowledgeBase: ViewBuilder = (payload) => {
  const base = record(payload)
  const name = text(base?.name)
  if (!base || !name) return undefined
  const indexing = record(base.indexing)
  const progress = num(indexing?.progress_pct)
  const fields = compact([
    labeled('status', { kind: 'term', group: 'status', value: baseStatus(base) }),
    labeled('description', fact(base.description, undefined, 300)),
    labeled('sources', numberFact(indexing?.total_sources)),
    labeled('chunks', numberFact(base.chunk_count)),
    labeled('progress', progress !== undefined && progress < 100 ? { kind: 'percent', value: progress } : undefined)
  ])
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
    blocks: [{ type: 'fields', items: fields }, ...(errors.length ? [{ type: 'rows' as const, rows: errors }] : [])]
  }
}

const sources: ViewBuilder = (payload) =>
  rowList(listOf(payload, 'items'), 'sources', (source) => {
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
  })

const jobs: ViewBuilder = (payload) =>
  rowList(listOf(payload, 'items'), 'jobs', (job) => {
    const type = text(job.type, 40)
    const progress = num(job.progress)
    return row(type ? { kind: 'term', group: 'job_type', value: type } : undefined, {
      facts: compact([
        job.status === 'running' && progress !== undefined ? { kind: 'percent', value: progress } : undefined,
        dateFact(job.created_at)
      ]),
      status: text(job.status, 40),
      note: text(job.error_message, 300)
    })
  })

export const atlasViews = {
  answer,
  chunks,
  jobs,
  knowledge_base: knowledgeBase,
  knowledge_bases: knowledgeBases,
  passages: search,
  sources
}
