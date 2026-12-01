import type { DialogistBlock, DialogistFact } from './card'
import { productPath } from './links'
import {
  compact,
  countFact,
  dateFact,
  fact,
  fields,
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

const runPath = (id: unknown) => productPath('runs', id)
const comparisonPath = (id: unknown) => productPath('comparisons', id)

const round = (value: unknown) => {
  const number = num(value)
  return number === undefined ? undefined : Math.round(number * 10) / 10
}

const scoreFact = (value: unknown) => numberFact(round(value), 'score')

const lengthOf = (value: unknown) => (Array.isArray(value) ? value.length : undefined)

const statusFact = (value: unknown): DialogistFact | undefined => {
  const status = text(value, 40)
  return status ? { kind: 'term', group: 'status', value: status } : undefined
}

function outcomes(passed: unknown, warned: unknown, failed: unknown): DialogistBlock | undefined {
  const counts = { passed: num(passed) ?? 0, warned: num(warned) ?? 0, failed: num(failed) ?? 0 }
  return counts.passed + counts.warned + counts.failed > 0 ? { type: 'outcomes', ...counts } : undefined
}

const runs: ViewBuilder = (payload) =>
  rowList(
    listOf(payload, 'runs'),
    'runs',
    (run) =>
      row(fact(run.name) ?? fact(run.kind), {
        path: runPath(run.id),
        facts: compact([
          fact(run.model) ?? fact(run.endpoint_name),
          fact(run.suite_name),
          countFact(run.dialogs, 'dialogs'),
          num(run.judged) ? scoreFact(run.mean_composite) : undefined,
          dateFact(run.created_at)
        ]),
        status: text(run.status, 40)
      }),
    '/runs'
  )

const VERDICTS = new Set(['fail', 'warn'])

const run: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const head = record(body?.run)
  const dialogs = records(body?.dialogs)
  if (!body || !head || !dialogs) return undefined
  const verdicts = (verdict: string) => dialogs.filter((dialog) => dialog.verdict === verdict).length
  // Failures first: they are why a person opens a run.
  const problems = dialogs
    .filter((dialog) => VERDICTS.has(String(dialog.verdict)))
    .sort((a, b) => Number(b.verdict === 'fail') - Number(a.verdict === 'fail'))
  const rows = compact(
    problems.map((dialog) =>
      row(fact(dialog.scenario_name), {
        facts: compact([scoreFact(dialog.composite)]),
        status: String(dialog.verdict)
      })
    )
  )
  return {
    subject: text(head.name),
    path: runPath(head.id ?? args?.id),
    total: { unit: 'dialogs', value: dialogs.length },
    blocks: compact([
      ...fields([
        labeled('status', statusFact(head.status)),
        labeled('suite', fact(record(body.meta)?.suite)),
        labeled('created', dateFact(head.created_at))
      ]),
      outcomes(verdicts('pass'), verdicts('warn'), verdicts('fail')),
      rows.length ? { type: 'rows' as const, rows } : undefined
    ])
  }
}

const report: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const composite = record(body?.composite)
  const verdicts = record(body?.verdicts)
  if (!body || !composite || !verdicts) return undefined
  const counted = outcomes(verdicts.pass, verdicts.warn, verdicts.fail)
  // A run with nothing judged yet reports zeroes.
  if (!num(composite.n) && !counted) return undefined
  const delta = round(record(body.baseline)?.composite_delta)
  const names = record(body.scenario_names) ?? {}
  // Scenario ids only key the two maps; a scenario without a name is left out rather than shown by id.
  const scenarios = Object.entries(record(body.per_scenario) ?? {})
    .map(([id, stats]) => ({ name: text(names[id]), mean: round((stats as Payload | null)?.mean) }))
    .filter((scenario) => scenario.name)
    .sort((a, b) => (a.mean ?? 0) - (b.mean ?? 0))
  const rows = compact(
    scenarios.map((scenario) => row(fact(scenario.name), { facts: compact([numberFact(scenario.mean, 'score')]) }))
  )
  const stats = compact([
    labeled('average_score', numberFact(round(composite.mean))),
    labeled('dialogs', numberFact(composite.n)),
    labeled('change', delta === undefined ? undefined : { kind: 'number', value: delta, signed: true })
  ])
  return {
    path: runPath(args?.id ?? body.run_id),
    blocks: compact([
      { type: 'stats' as const, items: stats },
      counted,
      rows.length ? { type: 'rows' as const, rows } : undefined
    ])
  }
}

/** One run answers itself, a suite the run it started, a batch only that run's id. */
const createdRun: ViewBuilder = (payload) => {
  const body = record(payload)
  const head = record(body?.run) ?? body
  const path = runPath(head?.id ?? body?.run_id)
  if (!body || !head || !path) return undefined
  return {
    subject: text(head.name),
    path,
    blocks: fields([labeled('status', statusFact(head.status)), labeled('dialogs', numberFact(body.dialogs))])
  }
}

/** The scorecard names each configuration under the server's composite key of its five parts. */
const CONFIG_KEY = ['run_id', 'endpoint_id', 'prompt_version_id', 'profile_version_id', 'mirror_version_id'] as const

function scorecardTable(scorecard: Payload[], names: Payload): DialogistBlock {
  const rows = scorecard.map((entry, index) => {
    const config = record(entry.config) ?? {}
    const named = record(names[CONFIG_KEY.map((part) => String(config[part] ?? '')).join('|')]) ?? {}
    const title = compact([text(named.model), text(named.prompt), text(named.run)]).join(' · ')
    const verdicts = record(entry.verdicts) ?? {}
    const cells: Array<DialogistFact | undefined> = [
      { kind: 'text', text: title || `#${index + 1}` },
      numberFact(round(record(entry.composite)?.mean)),
      numberFact(verdicts.pass),
      numberFact(verdicts.fail),
      numberFact(entry.n)
    ]
    return cells.map((cell) => cell ?? { kind: 'text' as const, text: '—' })
  })
  return {
    type: 'table',
    columns: [
      { field: 'configuration' },
      { field: 'average_score' },
      { field: 'passed' },
      { field: 'failed' },
      { field: 'dialogs' }
    ],
    rows
  }
}

const comparisonFields = (body: Payload) =>
  fields([
    labeled('runs', numberFact(lengthOf(body.run_ids))),
    labeled('comment', fact(body.notes, undefined, 300)),
    labeled('created', dateFact(body.created_at))
  ])

/** A scorecard or the comparison itself; its matrix and divergence views stay plain tool calls. */
const comparison: ViewBuilder = (payload, args) => {
  const body = record(payload)
  const scorecard = records(body?.scorecard)
  const subject = text(body?.name)
  const blocks = scorecard?.length
    ? [scorecardTable(scorecard, record(body?.names) ?? {})]
    : body && subject && Array.isArray(body.run_ids)
      ? comparisonFields(body)
      : []
  if (!blocks.length) return undefined
  return { ...(subject && { subject }), path: comparisonPath(args?.id ?? body?.id), blocks }
}

const comparisons: ViewBuilder = (payload) =>
  rowList(
    listOf(payload, 'comparisons'),
    'items',
    (entry) =>
      row(fact(entry.name), {
        path: comparisonPath(entry.id),
        facts: compact([numberFact(lengthOf(entry.run_ids), 'runs'), dateFact(entry.created_at)])
      }),
    '/comparisons'
  )

const createdComparison: ViewBuilder = (payload) => {
  const body = record(payload)
  const subject = text(body?.name)
  const path = comparisonPath(body?.id)
  if (!body || (!subject && !path)) return undefined
  return { subject, path, blocks: comparisonFields(body) }
}

/** Polygon has one page for all scenarios and one for all suites, none for each. */
const scenarios: ViewBuilder = (payload) =>
  rowList(
    listOf(payload, 'scenarios'),
    'items',
    (entry) => row(fact(entry.name), { facts: compact([dateFact(entry.updated_at ?? entry.created_at)]) }),
    '/scenarios'
  )

const scenario: ViewBuilder = (payload) => {
  const body = record(payload)
  const subject = text(body?.name)
  if (!body || !subject) return undefined
  return {
    subject,
    path: '/scenarios',
    blocks: fields([
      labeled('repeats', numberFact(body.repeats)),
      labeled('created', dateFact(body.created_at)),
      labeled('updated', dateFact(body.updated_at))
    ])
  }
}

const createdScenario: ViewBuilder = (payload) => {
  const subject = text(record(payload)?.name)
  return subject ? { subject, path: '/scenarios', blocks: [] } : undefined
}

const suiteSize = (suite: Payload) => ({
  scenarios: lengthOf(suite.scenarios),
  configurations: lengthOf(suite.sut_configs)
})

const suites: ViewBuilder = (payload) =>
  rowList(
    listOf(payload, 'suites'),
    'items',
    (entry) => {
      const size = suiteSize(entry)
      return row(fact(entry.name), {
        facts: compact([numberFact(size.scenarios, 'scenarios'), numberFact(size.configurations, 'configurations')])
      })
    },
    '/pipelines'
  )

const suite: ViewBuilder = (payload) => {
  const body = record(payload)
  const subject = text(body?.name)
  if (!body || !subject) return undefined
  const size = suiteSize(body)
  return {
    subject,
    path: '/pipelines',
    blocks: fields([
      labeled('scenarios', numberFact(size.scenarios)),
      labeled('configurations', numberFact(size.configurations)),
      labeled('created', dateFact(body.created_at))
    ])
  }
}

/** Polygon accounts its evaluation work in tokens by role, today and since the month began. */
const costs: ViewBuilder = (payload) => {
  const body = record(payload)
  const today = records(body?.today)
  const month = records(body?.month)
  if (!today || !month || (!today.length && !month.length)) return undefined
  const spent = (entry: Payload) => (num(entry.prompt_tokens) ?? 0) + (num(entry.completion_tokens) ?? 0)
  const byRole = (entries: Payload[]) => new Map(entries.map((entry) => [text(entry.role, 40) ?? '—', spent(entry)]))
  const [day, whole] = [byRole(today), byRole(month)]
  const total = (spends: Map<string, number>) => [...spends.values()].reduce((sum, value) => sum + value, 0)
  const number = (value: number): DialogistFact => ({ kind: 'number', value })
  return {
    blocks: [
      {
        type: 'stats',
        items: [
          { label: { field: 'today' }, value: number(total(day)) },
          { label: { field: 'month' }, value: number(total(whole)) }
        ]
      },
      {
        type: 'table',
        columns: [{ field: 'role' }, { field: 'today' }, { field: 'month' }],
        rows: [...new Set([...whole.keys(), ...day.keys()])].map((role) => [
          { kind: 'text', text: role },
          number(day.get(role) ?? 0),
          number(whole.get(role) ?? 0)
        ])
      }
    ]
  }
}

export const polygonViews = {
  comparison,
  comparisons,
  costs,
  createdComparison,
  createdRun,
  createdScenario,
  report,
  run,
  runs,
  scenario,
  scenarios,
  suite,
  suites
}
