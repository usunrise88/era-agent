import type { DialogistBlock, DialogistFact } from './card'
import {
  compact,
  countFact,
  dateFact,
  fact,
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

const round = (value: unknown) => {
  const number = num(value)
  return number === undefined ? undefined : Math.round(number * 10) / 10
}

const scoreFact = (value: unknown) => numberFact(round(value), 'score')

function outcomes(passed: unknown, warned: unknown, failed: unknown): DialogistBlock | undefined {
  const counts = { passed: num(passed) ?? 0, warned: num(warned) ?? 0, failed: num(failed) ?? 0 }
  return counts.passed + counts.warned + counts.failed > 0 ? { type: 'outcomes', ...counts } : undefined
}

const runs: ViewBuilder = (payload) =>
  rowList(listOf(payload, 'runs'), 'runs', (run) =>
    row(fact(run.name) ?? fact(run.kind), {
      facts: compact([
        fact(run.model) ?? fact(run.endpoint_name),
        fact(run.suite_name),
        countFact(run.dialogs, 'dialogs'),
        num(run.judged) ? scoreFact(run.mean_composite) : undefined,
        dateFact(run.created_at)
      ]),
      status: text(run.status, 40)
    })
  )

const VERDICTS = new Set(['fail', 'warn'])

const run: ViewBuilder = (payload) => {
  const body = record(payload)
  const head = record(body?.run)
  const dialogs = records(body?.dialogs)
  if (!body || !head || !dialogs) return undefined
  const verdicts = (verdict: string) => dialogs.filter((dialog) => dialog.verdict === verdict).length
  const status = text(head.status, 40)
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
    total: { unit: 'dialogs', value: dialogs.length },
    blocks: compact([
      {
        type: 'fields' as const,
        items: compact([
          labeled('status', status ? { kind: 'term', group: 'status', value: status } : undefined),
          labeled('suite', fact(record(body.meta)?.suite)),
          labeled('created', dateFact(head.created_at))
        ])
      },
      outcomes(verdicts('pass'), verdicts('warn'), verdicts('fail')),
      rows.length ? { type: 'rows' as const, rows } : undefined
    ])
  }
}

const report: ViewBuilder = (payload) => {
  const body = record(payload)
  const composite = record(body?.composite)
  const verdicts = record(body?.verdicts)
  if (!body || !composite || !verdicts) return undefined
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
    blocks: compact([
      { type: 'stats' as const, items: stats },
      outcomes(verdicts.pass, verdicts.warn, verdicts.fail),
      rows.length ? { type: 'rows' as const, rows } : undefined
    ])
  }
}

/** The scorecard names each configuration under the server's composite key of its five parts. */
const CONFIG_KEY = ['run_id', 'endpoint_id', 'prompt_version_id', 'profile_version_id', 'mirror_version_id'] as const

const comparison: ViewBuilder = (payload) => {
  const body = record(payload)
  const scorecard = records(body?.scorecard)
  if (!body || !scorecard?.length) return undefined
  const names = record(body.names) ?? {}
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
    blocks: [
      {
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
    ]
  }
}

export const polygonViews = { comparison, run, run_report: report, runs }
