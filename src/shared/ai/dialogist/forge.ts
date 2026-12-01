import type { DialogistRow } from './card'
import { productPath } from './links'
import {
  compact,
  countFact,
  dateFact,
  fact,
  fields,
  labeled,
  numberFact,
  type Payload,
  record,
  records,
  row,
  termFact,
  text,
  versionFact
} from './read'
import { listOf, rowList, type ViewBuilder } from './views'

const agentPath = (id: unknown) => productPath('agents', id)
const robotPath = (id: unknown) => productPath('robots', id)
const toolPath = (id: unknown) => productPath('tools', id)

const agentStatus = (agent: Payload) =>
  agent.archived === true ? 'archived' : agent.active_version == null ? 'draft' : 'published'

const agents: ViewBuilder = (payload) =>
  rowList(
    listOf(payload, 'agents'),
    'agents',
    (agent) =>
      row(fact(agent.name), {
        path: agentPath(agent.id),
        facts: compact([
          termFact('agent_kind', agent.kind),
          versionFact(agent.active_version),
          dateFact(agent.created_at, undefined, true)
        ]),
        status: agentStatus(agent)
      }),
    '/agents'
  )

const agent: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const name = text(body?.name)
  if (!body || !name) return undefined
  return {
    subject: name,
    path: agentPath(body.id ?? args?.agent),
    blocks: fields([
      labeled('status', { kind: 'term', group: 'status', value: agentStatus(body) }),
      labeled('version', versionFact(body.active_version)),
      labeled('versions', numberFact(body.versions)),
      labeled('kind', termFact('agent_kind', body.kind)),
      labeled('description', fact(body.description, undefined, 300)),
      labeled('created', dateFact(body.created_at, undefined, true))
    ])
  }
}

/** The wizard answers the agent next to its version and robot; the plain call answers the agent. */
const createdAgent: ViewBuilder = (payload) => {
  const body = record(record(payload)?.agent) ?? record(payload)
  const name = text(body?.name)
  if (!body || !name) return undefined
  return {
    subject: name,
    path: agentPath(body.id),
    blocks: fields([
      labeled('kind', termFact('agent_kind', body.kind)),
      labeled('description', fact(body.description, undefined, 300))
    ])
  }
}

/** Versions have no page of their own: the card opens the agent or the tool they belong to. */
const ownerPath = (args: Payload | undefined) => (args?.tool ? toolPath(args.tool) : agentPath(args?.agent))

const versions: ViewBuilder = (payload, args) =>
  rowList(
    listOf(payload, 'versions'),
    'versions',
    (version) =>
      row(versionFact(version.number ?? version.version), {
        facts: compact([fact(version.comment), dateFact(version.created_at, undefined, true)])
      }),
    ownerPath(args)
  )

const version: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const number = versionFact(body?.number ?? body?.version)
  if (!body || !number) return undefined
  return {
    path: ownerPath(args),
    blocks: fields([
      labeled('version', number),
      labeled('comment', fact(body.comment, undefined, 300)),
      labeled('created', dateFact(body.created_at))
    ])
  }
}

/** What a person should know first: a robot that is off or failed to reach Era says so. */
function robotStatus(robot: Payload): string | undefined {
  if (robot.archived === true) return 'archived'
  if (robot.enabled === false) return 'disabled'
  return text(robot.era_sync, 40)
}

function robotRow(robot: Payload): DialogistRow | undefined {
  return row(fact(robot.name), {
    path: robotPath(robot.id),
    facts: compact([fact(robot.code), versionFact(record(robot.agent)?.version)]),
    status: robotStatus(robot),
    note: text(robot.era_error, 300)
  })
}

const robots: ViewBuilder = (payload) => rowList(listOf(payload, 'robots'), 'robots', robotRow, '/robots')

const robot: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const name = text(body?.name)
  if (!body || !name) return undefined
  const status = robotStatus(body)
  const children = compact(
    (records(body.children) ?? []).map((child) => row(fact(child.name), { path: robotPath(child.id) }))
  )
  return {
    subject: name,
    path: robotPath(body.id ?? args?.robot),
    blocks: [
      ...fields([
        labeled('status', status ? { kind: 'term', group: 'status', value: status } : undefined),
        labeled('error', fact(body.era_error, undefined, 300)),
        labeled('version', versionFact(record(body.agent)?.version)),
        labeled('versions', numberFact(body.versions)),
        labeled('parent', fact(record(body.parent)?.name)),
        labeled('description', fact(body.description, undefined, 300))
      ]),
      ...(children.length ? [{ type: 'rows' as const, rows: children }] : [])
    ]
  }
}

const createdRobot: ViewBuilder = (payload) => {
  const body = record(payload)
  const name = text(body?.name)
  if (!body || !name) return undefined
  return {
    subject: name,
    path: robotPath(body.id),
    blocks: fields([
      labeled('version', versionFact(record(body.agent)?.version)),
      labeled('description', fact(body.description, undefined, 300))
    ])
  }
}

const tools: ViewBuilder = (payload) =>
  rowList(
    listOf(payload, 'tools'),
    'items',
    (tool) =>
      row(fact(tool.name) ?? fact(tool.code), {
        path: toolPath(tool.id),
        facts: compact([fact(tool.kind), countFact(tool.versions, 'versions')]),
        status: tool.archived === true ? 'archived' : undefined
      }),
    '/tools'
  )

const tool: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const name = text(body?.name)
  if (!body || !name) return undefined
  return {
    subject: name,
    path: toolPath(body.id ?? args?.tool),
    blocks: fields([
      labeled('status', body.archived === true ? { kind: 'term', group: 'status', value: 'archived' } : undefined),
      labeled('type', fact(body.kind)),
      labeled('versions', numberFact(body.versions)),
      labeled('created', dateFact(body.created_at, undefined, true))
    ])
  }
}

/** A tool made from a template or a scheme comes next to its first version. */
const createdTool: ViewBuilder = (payload) => {
  const body = record(record(payload)?.tool) ?? record(payload)
  const name = text(body?.name)
  if (!body || !name) return undefined
  return { subject: name, path: toolPath(body.id), blocks: fields([labeled('type', fact(body.kind))]) }
}

export const forgeViews = {
  agent,
  agents,
  createdAgent,
  createdRobot,
  createdTool,
  robot,
  robots,
  tool,
  tools,
  version,
  versions
}
