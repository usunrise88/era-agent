import { describe, expect, it } from 'vitest'

import {
  buildDialogistCard,
  DIALOGIST_CARD_MAX_BYTES,
  dialogistCardSchema,
  isManagedDialogistServer,
  readPrismTitles
} from '..'

// Every payload here is invented; only the field names follow what the products answer.
const ID = '0197a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b'

/** An MCP result as the Dialogist server sends it: indented JSON text plus structured content. */
const mcp = (payload: unknown) => ({
  content: [{ type: 'text', text: JSON.stringify(payload, null, 1) }],
  structuredContent: Array.isArray(payload) ? { result: payload } : payload
})

const ANSWERS: Array<[tool: string, view: string, payload: unknown]> = [
  [
    'atlas_ask',
    'answer',
    {
      answer: 'Возврат — 14 дней [1].',
      sources: [{ source_id: ID, title: 'Регламент возврата', uri: 'https://docs.example.com/return', score: 0.4 }],
      model: 'demo'
    }
  ],
  [
    'atlas_kb_list',
    'knowledge_bases',
    [{ id: ID, name: 'Регламенты', active: true, status: 'active', chunk_count: 2140 }]
  ],
  [
    'atlas_kb_get',
    'knowledge_base',
    {
      id: ID,
      name: 'Тарифы',
      status: 'error',
      active: true,
      chunk_count: 12,
      indexing: {
        total_sources: 3,
        progress_pct: 66,
        errors: [{ id: ID, uri: 'https://example.com/a', error_message: '404' }]
      }
    }
  ],
  [
    'atlas_sources_list',
    'sources',
    { items: [{ id: ID, type: 'url', uri: 'https://example.com/faq', status: 'ready', chunk_count: 8 }], total: 1 }
  ],
  [
    'atlas_search',
    'passages',
    { results: [{ text: 'Пломбы сохранены.', score: 0.9, source_url: 'https://example.com/r', title: 'Приёмка' }] }
  ],
  ['atlas_chunks_list', 'chunks', { items: [{ id: ID, text: 'Фрагмент', title: 'Прайс' }], next_offset: null }],
  ['atlas_jobs_list', 'jobs', { items: [{ id: ID, type: 'reindex', status: 'running', progress: 40 }], total: 1 }],
  [
    'forge_agents_list',
    'agents',
    { agents: [{ id: 'sales', name: 'Первая линия', kind: 'classic', active_version: 12, archived: false }] }
  ],
  ['forge_agent_get', 'agent', { id: 'sales', name: 'Первая линия', kind: 'staged', active_version: null }],
  ['forge_versions_list', 'versions', { versions: [{ number: 3, comment: 'Новые тарифы', created_by: ID }] }],
  ['forge_version_get', 'version', { number: 3, comment: 'Новые тарифы', document: { config: {} } }],
  [
    'forge_kinds_list',
    'agent_kinds',
    { kinds: [{ kind: 'classic', status: 'ready', catalog: { name: { ru: 'Один промпт', en: 'One prompt' } } }] }
  ],
  [
    'forge_robots_list',
    'robots',
    { robots: [{ id: ID, name: 'Напоминания', code: 'remind', enabled: true, era_sync: 'synced' }] }
  ],
  ['forge_robot_get', 'robot', { id: ID, name: 'Напоминания', enabled: false, children: [{ name: 'Дочерний' }] }],
  ['forge_session_turn', 'test_reply', { turn: ID, reply: 'Здравствуйте!', actions: [{ type: 'control' }] }],
  ['forge_session_end', 'result', { ended: true, outcome: 'completed', result: { summary: 'Клиент записан' } }],
  [
    'polygon_runs_list',
    'runs',
    [{ id: ID, name: 'Регресс #4', status: 'succeeded', dialogs: 50, judged: 50, mean_composite: 81.25 }]
  ],
  [
    'polygon_run_get',
    'run',
    {
      run: { id: ID, name: 'Регресс #4', status: 'succeeded' },
      dialogs: [
        { id: ID, verdict: 'pass', scenario_name: 'Оплата' },
        { id: ID, verdict: 'fail', scenario_name: 'Возврат без чека', composite: 30 }
      ]
    }
  ],
  [
    'polygon_run_report',
    'run_report',
    {
      run_id: ID,
      composite: { n: 2, mean: 70.5 },
      verdicts: { pass: 1, warn: 0, fail: 1 },
      per_scenario: { [ID]: { mean: 30 } },
      scenario_names: { [ID]: 'Возврат без чека' }
    }
  ],
  [
    'polygon_comparison_get',
    'comparison',
    {
      scorecard: [
        { config: { run_id: 'r', endpoint_id: 'e' }, n: 4, composite: { mean: 60 }, verdicts: { pass: 3, fail: 1 } }
      ],
      names: { 'r|e|||': { model: 'demo-model', prompt: 'Продажи v2' } }
    }
  ],
  [
    'prism_query',
    'statistics',
    {
      kind: 'table',
      columns: [
        { name: 'conversation.robot', role: 'dimension' },
        { name: 'conversation.count', role: 'measure', unit: 'count' }
      ],
      rows: [
        ['Первая линия', 842],
        [ID, 442]
      ],
      truncated: false
    }
  ],
  ['prism_live', 'live', { active: 3, robots: { [ID]: 2 } }],
  ['secondchain_calls_live', 'calls', [{ call_id: ID, session_id: ID, caller: '101', callee: '202', is_active: true }]],
  [
    'secondchain_sessions_list',
    'sessions',
    [{ id: 7, session_id: ID, template_name: 'Первая линия', status: 'completed', duration_seconds: 167 }]
  ],
  [
    'secondchain_session_get',
    'session',
    { session_id: ID, status: 'completed', context: { external_template_name: 'Первая линия' } }
  ],
  ['secondchain_robots_list', 'robots', [{ id: 4, code: 'line-1', name: 'Первая линия' }]],
  [
    'whoami',
    'account',
    { user: { name: 'Анна' }, org: { id: ID, name: 'Ромашка' }, scopes: ['atlas:read', 'content'], hint: 'x' }
  ]
]

/** Everything the card would put on screen: link targets and the card's own bookkeeping are not shown. */
function visibleText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (!value || typeof value !== 'object') return ''
  return Object.entries(value)
    .filter(([key]) => key !== 'href')
    .map(([, child]) => visibleText(child))
    .join(' ')
}

describe('buildDialogistCard', () => {
  it.each(ANSWERS)('draws %s as the %s view, valid and without ids', (tool, view, payload) => {
    const card = buildDialogistCard(tool, mcp(payload))
    expect(card?.view).toBe(view)
    expect(dialogistCardSchema.parse(card)).toEqual(card)
    expect(visibleText(card)).not.toContain(ID)
    expect(visibleText(card).replace(/\s/g, '').length).toBeGreaterThan(10)
  })

  it('keeps the answer sources in citation order with their links', () => {
    const card = buildDialogistCard(
      'atlas_ask',
      mcp({
        answer: 'Да [1][2].',
        sources: [{ uri: 'contract.pdf' }, { title: 'FAQ', uri: 'https://example.com/faq' }]
      })
    )
    expect(card?.blocks[0]).toMatchObject({
      type: 'answer',
      sources: [{ title: 'contract.pdf' }, { title: 'FAQ', href: 'https://example.com/faq' }]
    })
  })

  it('links only web addresses', () => {
    const card = buildDialogistCard(
      'atlas_sources_list',
      mcp({ items: [{ uri: 'javascript:alert(1)', status: 'ready' }], total: 1 })
    )
    expect(JSON.stringify(card)).not.toContain('href')
  })

  it('keeps the words that only look like success apart from it', () => {
    const card = buildDialogistCard(
      'forge_knowledge_bases',
      mcp({ connected: true, bases: [{ name: 'Архив', active: false, status: 'active' }] })
    )
    expect(card?.blocks[0]).toMatchObject({ rows: [{ status: 'disabled' }] })
  })

  it('reads a list the app bridge repeated after the server text, as the stored part carries it', () => {
    const payload = [{ name: 'Регламенты', active: true, status: 'active' }]
    const stored = `${JSON.stringify(payload, null, 1)}\n${JSON.stringify({ result: payload })}`
    expect(buildDialogistCard('atlas_kb_list', stored)).toMatchObject({ view: 'knowledge_bases' })
  })

  it('says the raw result is the only record when all that is left is cut-off text', () => {
    const cut = `${JSON.stringify({ items: [{ name: 'x'.repeat(200) }] }).slice(0, 90)}\n[MCP result truncated: …]`
    expect(buildDialogistCard('atlas_sources_list', cut)?.blocks).toEqual([{ type: 'message', message: 'raw_only' }])
  })

  it('stays within the size a codemode call can keep, and counts what it dropped', () => {
    const items = Array.from({ length: 200 }, (_, index) => ({
      uri: `https://example.com/${index}/${'p'.repeat(150)}`,
      status: 'ready',
      chunk_count: index
    }))
    const card = buildDialogistCard('atlas_sources_list', mcp({ items, total: 5000 }))!
    const block = card.blocks[0]
    if (block.type !== 'rows') throw new Error('expected rows')
    expect(new TextEncoder().encode(JSON.stringify(card)).length).toBeLessThanOrEqual(DIALOGIST_CARD_MAX_BYTES)
    expect(block.rows.length).toBeGreaterThan(20)
    expect(block.rows.length + block.more!).toBe(5000)
    expect(card.total).toEqual({ unit: 'sources', value: 5000 })
  })

  it('gives an unknown tool a neutral view of names and states, never ids or secrets', () => {
    const card = buildDialogistCard(
      'forge_widgets_list',
      mcp({ widgets: [{ id: ID, name: 'Виджет', api_key: 'secret' }] })
    )
    expect(card).toMatchObject({ product: 'forge', view: 'result', total: { unit: 'items', value: 1 } })
    expect(JSON.stringify(card)).not.toMatch(new RegExp(`${ID}|secret`))
  })

  it('falls back to the neutral view when a known tool answers something else', () => {
    const card = buildDialogistCard('atlas_ask', mcp({ detail: 'rate window', retry_in: 5 }))
    expect(card).toMatchObject({ product: 'atlas', view: 'result' })
  })

  it('confirms a write that answers nothing but ids', () => {
    const card = buildDialogistCard('atlas_source_add', mcp({ source_id: ID, job_id: ID, task_id: ID }))
    expect(card?.blocks).toEqual([{ type: 'message', message: 'done' }])
  })

  it('names statistics columns and values as the Prism catalog does, over the queried period', () => {
    const titles = readPrismTitles({
      entities: [
        {
          dimensions: [
            {
              name: 'conversation.channel',
              title: { ru: 'Канал', en: 'Channel' },
              value_titles: { phone: { ru: 'Телефон', en: 'Phone' } }
            }
          ],
          measures: [{ name: 'conversation.count', title: { ru: 'Диалоги', en: 'Conversations' } }]
        }
      ]
    })
    const answer = mcp({
      columns: [
        { name: 'conversation.channel', role: 'dimension' },
        { name: 'conversation.count', role: 'measure', unit: 'count' }
      ],
      rows: [['phone', 842]],
      time: { from: '2026-11-01T00:00:00Z', to: '2026-11-08T00:00:00Z' }
    })

    expect(buildDialogistCard('prism_query', answer, undefined, titles)).toMatchObject({
      period: { from: '2026-11-01T00:00:00Z', to: '2026-11-08T00:00:00Z' },
      blocks: [
        {
          type: 'table',
          columns: [{ titles: { ru: 'Канал' } }, { titles: { ru: 'Диалоги' } }],
          rows: [[{ titles: { ru: 'Телефон' } }, { kind: 'number', value: 842 }]]
        }
      ]
    })
  })

  it('says a list is empty', () => {
    expect(buildDialogistCard('atlas_kb_list', mcp([]))?.blocks).toEqual([{ type: 'message', message: 'empty' }])
  })

  it.each([null, undefined, 42, true, [[1, 2]], { items: 'no' }, { answer: 7 }, 'plain words', ''])(
    'never throws on %j',
    (response) => {
      expect(() => buildDialogistCard('atlas_ask', response)).not.toThrow()
    }
  )
})

describe('isManagedDialogistServer', () => {
  it('accepts only the server the app installed', () => {
    expect(isManagedDialogistServer({ name: '@cherry/dialogist', installSource: 'builtin' })).toBe(true)
    expect(isManagedDialogistServer({ name: '@cherry/dialogist', installSource: 'manual' })).toBe(false)
    expect(isManagedDialogistServer({ name: 'Dialogist', installSource: 'builtin' })).toBe(false)
  })
})
