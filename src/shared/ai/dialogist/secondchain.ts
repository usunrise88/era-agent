import type { DialogistFact } from './card'
import { productPath } from './links'
import { compact, dateFact, fact, fields, labeled, num, numberFact, type Payload, record, row, text } from './read'
import { listOf, rowList, type ViewBuilder } from './views'

const sessionPath = (id: unknown) => productPath('sessions', id)

const route = (caller: unknown, callee: unknown) => compact([text(caller, 40), text(callee, 40)]).join(' → ')

const duration = (seconds: unknown): DialogistFact | undefined => {
  const value = num(seconds)
  return value === undefined ? undefined : { kind: 'duration', seconds: value }
}

/** A call or session that is `active` is going on now, which reads differently from an active base. */
const sessionStatus = (value: unknown) => (value === 'active' ? 'live' : text(value, 40))

const calls: ViewBuilder = (payload) =>
  rowList(
    listOf(payload, 'calls'),
    'calls',
    (call) =>
      row(fact(route(call.caller, call.callee)), {
        path: sessionPath(call.session_id),
        status: call.is_active === false ? 'inactive' : 'live'
      }),
    '/sessions'
  )

const sessions: ViewBuilder = (payload) =>
  rowList(
    listOf(payload, 'sessions'),
    'sessions',
    (session) => {
      const numbers = route(session.caller_number, session.callee_number)
      const robot = text(session.template_name)
      return row(fact(robot ?? numbers) ?? dateFact(session.started_at), {
        path: sessionPath(session.session_id),
        facts: compact([
          robot ? fact(numbers) : undefined,
          dateFact(session.started_at),
          duration(session.duration_seconds)
        ]),
        status: sessionStatus(session.status)
      })
    },
    '/sessions'
  )

/** `duration_seconds` is not on every answer, so a finished session is measured from its two times. */
function elapsed(session: Payload): number | undefined {
  const span = Date.parse(String(session.ended_at)) - Date.parse(String(session.started_at))
  return num(session.duration_seconds) ?? (span >= 0 ? span / 1000 : undefined)
}

const session: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const status = sessionStatus(body?.status)
  if (!body || !status) return undefined
  const context = record(body.context)
  const robot = text(context?.external_template_name) ?? text(body.template_name)
  const state = record(body.agent_state_final)
  const done = num(state?.goals_done)
  const total = num(state?.goals_total)
  const endedBy = text(body.end_side, 40)
  return {
    ...(robot && { subject: robot }),
    path: sessionPath(body.session_id ?? args?.session),
    blocks: fields([
      labeled('status', { kind: 'term', group: 'status', value: status }),
      labeled('caller', fact(route(body.caller_number, body.callee_number))),
      labeled('started', dateFact(body.started_at)),
      labeled('duration', duration(elapsed(body))),
      labeled('ended_by', endedBy ? { kind: 'term', group: 'side', value: endedBy } : undefined),
      labeled('goals', total ? { kind: 'text', text: `${done ?? 0} / ${total}` } : undefined)
    ])
  }
}

/** Robots as Era lists them: a code and a name. SecondChain has no page for one. */
const robotList: ViewBuilder = (payload) =>
  rowList(listOf(payload, 'robots'), 'robots', (robot) =>
    row(fact(robot.name), { facts: compact([fact(robot.code), fact(robot.description)]) })
  )

/** What the organization's calls have used up; an organization with no calls has nothing to show. */
const usage: ViewBuilder = (payload) => {
  const body = record(payload)
  const used = [num(body?.calls), num(body?.minutes), num(body?.tokens)]
  if (!body || !used.some(Boolean)) return undefined
  return {
    blocks: [
      {
        type: 'stats',
        items: compact([
          labeled('calls', numberFact(body.calls)),
          labeled('minutes', numberFact(body.minutes)),
          labeled('tokens', numberFact(body.tokens))
        ])
      }
    ]
  }
}

export const secondchainViews = { calls, robots: robotList, session, sessions, usage }
