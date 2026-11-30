import type { DialogistFact, DialogistRow } from './card'
import {
  compact,
  dateFact,
  fact,
  labeled,
  numberFact,
  type Payload,
  record,
  records,
  row,
  text,
  titlesOf,
  versionFact
} from './read'
import { listOf, rowList, type ViewBuilder } from './views'

const kindFact = (value: unknown): DialogistFact | undefined => {
  const kind = text(value, 40)
  return kind ? { kind: 'term', group: 'agent_kind', value: kind } : undefined
}

const agentStatus = (agent: Payload) =>
  agent.archived === true ? 'archived' : agent.active_version == null ? 'draft' : 'published'

const agents: ViewBuilder = (payload) =>
  rowList(listOf(payload, 'agents'), 'agents', (agent) =>
    row(fact(agent.name), {
      facts: compact([
        kindFact(agent.kind),
        versionFact(agent.active_version),
        dateFact(agent.created_at, undefined, true)
      ]),
      status: agentStatus(agent)
    })
  )

const agent: ViewBuilder = (payload) => {
  const body = record(payload)
  const name = text(body?.name)
  if (!body || !name) return undefined
  return {
    subject: name,
    blocks: [
      {
        type: 'fields',
        items: compact([
          labeled('status', { kind: 'term', group: 'status', value: agentStatus(body) }),
          labeled('version', versionFact(body.active_version)),
          labeled('versions', numberFact(body.versions)),
          labeled('kind', kindFact(body.kind)),
          labeled('description', fact(body.description, undefined, 300)),
          labeled('created', dateFact(body.created_at, undefined, true))
        ])
      }
    ]
  }
}

/** The kinds' cards carry their names and descriptions in both languages; one still in the works says so. */
const agentKinds: ViewBuilder = (payload) =>
  rowList(listOf(payload, 'kinds'), 'items', (entry) => {
    const card = record(entry.catalog)
    const name = titlesOf(card?.name)
    const description = titlesOf(card?.description)
    return row(name ? { kind: 'text', text: name.en, titles: name } : fact(entry.kind), {
      facts: compact([description ? { kind: 'text' as const, text: description.en, titles: description } : undefined]),
      status: entry.status === 'wip' ? 'wip' : undefined
    })
  })

const versionRow = (version: Payload) =>
  row(versionFact(version.number ?? version.version), {
    facts: compact([fact(version.comment), dateFact(version.created_at, undefined, true)])
  })

const versions: ViewBuilder = (payload) => rowList(listOf(payload, 'versions'), 'versions', versionRow)

const version: ViewBuilder = (payload) => {
  const body = record(payload)
  const number = versionFact(body?.number ?? body?.version)
  if (!body || !number) return undefined
  return {
    blocks: [
      {
        type: 'fields',
        items: compact([
          labeled('version', number),
          labeled('comment', fact(body.comment, undefined, 300)),
          labeled('created', dateFact(body.created_at))
        ])
      }
    ]
  }
}

/** What a person should know first: a robot that is off or failed to reach Era says so. */
function robotStatus(robot: Payload): string | undefined {
  if (robot.archived === true) return 'archived'
  if (robot.enabled === false) return 'disabled'
  return text(robot.era_sync, 40)
}

function robotRow(robot: Payload): DialogistRow | undefined {
  const agentVersion = record(robot.agent)?.version
  return row(fact(robot.name), {
    facts: compact([fact(robot.code), versionFact(agentVersion)]),
    status: robotStatus(robot),
    note: text(robot.era_error, 300)
  })
}

const robots: ViewBuilder = (payload) => rowList(listOf(payload, 'robots'), 'robots', robotRow)

const robot: ViewBuilder = (payload) => {
  const body = record(payload)
  const name = text(body?.name)
  if (!body || !name) return undefined
  const status = robotStatus(body)
  const children = compact((records(body.children) ?? []).map((child) => row(fact(child.name))))
  return {
    subject: name,
    blocks: [
      {
        type: 'fields',
        items: compact([
          labeled('status', status ? { kind: 'term', group: 'status', value: status } : undefined),
          labeled('error', fact(body.era_error, undefined, 300)),
          labeled('version', versionFact(record(body.agent)?.version)),
          labeled('versions', numberFact(body.versions)),
          labeled('parent', fact(record(body.parent)?.name)),
          labeled('description', fact(body.description, undefined, 300))
        ])
      },
      ...(children.length ? [{ type: 'rows' as const, rows: children }] : [])
    ]
  }
}

/** One turn of a test conversation; a failed turn carries an error code instead of a reply. */
const testReply: ViewBuilder = (payload) => {
  const body = record(payload)
  const reply = text(body?.reply, 4000)
  const error = text(body?.error, 200)
  if (!body || (!reply && !error)) return undefined
  const actions = records(body.actions)?.length
  return {
    ...(actions && { total: { unit: 'items' as const, value: actions } }),
    blocks: compact([
      reply ? { type: 'quote' as const, text: reply } : undefined,
      error ? { type: 'fields' as const, items: compact([labeled('error', fact(error))]) } : undefined
    ])
  }
}

/** Closing a test conversation answers how it ended and, once built, its summary. */
export const sessionEnd: ViewBuilder = (payload) => {
  const body = record(payload)
  if (!body || typeof body.ended !== 'boolean') return undefined
  const summary = text(record(body.result)?.summary, 4000)
  const outcome = labeled('outcome', fact(body.outcome))
  return {
    blocks: compact([
      outcome ? { type: 'fields' as const, items: [outcome] } : undefined,
      summary ? { type: 'quote' as const, text: summary } : undefined,
      !outcome && !summary ? { type: 'message' as const, message: 'done' as const } : undefined
    ])
  }
}

export const forgeViews = { agent, agentKinds, agents, robot, robots, test_reply: testReply, version, versions }
