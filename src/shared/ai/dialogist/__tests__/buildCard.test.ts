import { describe, expect, it } from 'vitest'

import {
  buildDialogistCard,
  DIALOGIST_CARD_MAX_BYTES,
  dialogistCardSchema,
  hasDialogistCard,
  isManagedDialogistServer,
  readPrismTitles,
  resolveDialogistPath
} from '..'

// Every payload here is invented; only the field names follow what the products answer.
const ID = '0197a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b'

/** An MCP result as the Dialogist server sends it: indented JSON text plus structured content. */
const mcp = (payload: unknown) => ({
  content: [{ type: 'text', text: JSON.stringify(payload, null, 1) }],
  structuredContent: Array.isArray(payload) ? { result: payload } : payload
})

type Answer = [tool: string, view: string, path: string | undefined, payload: unknown, args?: unknown]

const ANSWERS: Answer[] = [
  [
    'atlas_ask',
    'answer',
    '/kb/base-1',
    {
      answer: 'Возврат — 14 дней [1].',
      sources: [{ knowledge_base_id: 'base-1', title: 'Регламент возврата', uri: 'https://docs.example.com/return' }]
    }
  ],
  [
    'atlas_search',
    'passages',
    '/kbs',
    {
      results: [
        { text: 'Пломбы сохранены.', title: 'Приёмка', knowledge_base_id: 'base-1' },
        { text: 'Чек не нужен.', title: 'Возврат', knowledge_base_id: 'base-2' }
      ]
    }
  ],
  ['atlas_kb_list', 'knowledge_bases', '/kbs', [{ id: ID, name: 'Регламенты', active: true, status: 'active' }]],
  ['atlas_kb_get', 'knowledge_base', `/kb/${ID}`, { id: ID, name: 'Тарифы', active: true, chunk_count: 12 }],
  [
    'atlas_sources_list',
    'sources',
    '/kb/base-1',
    { items: [{ id: ID, type: 'url', uri: 'https://example.com/faq', status: 'ready' }], total: 1 },
    { kb: 'base-1' }
  ],
  ['forge_agents_list', 'agents', '/agents', { agents: [{ id: 'sales', name: 'Первая линия', active_version: 12 }] }],
  ['forge_agent_get', 'agent', '/agents/sales', { id: 'sales', name: 'Первая линия', active_version: null }],
  ['forge_robots_list', 'robots', '/robots', { robots: [{ id: ID, name: 'Напоминания', enabled: true }] }],
  ['forge_robot_get', 'robot', `/robots/${ID}`, { id: ID, name: 'Напоминания', enabled: false }],
  ['forge_tools_list', 'tools', '/tools', { tools: [{ id: 'crm_lead', name: 'Заявка в CRM', kind: 'http' }] }],
  ['forge_tool_get', 'tool', '/tools/crm_lead', { id: 'crm_lead', name: 'Заявка в CRM', kind: 'http', versions: 2 }],
  [
    'forge_versions_list',
    'versions',
    '/agents/sales',
    { versions: [{ number: 3, comment: 'Новые тарифы', created_by: ID }] },
    { agent: 'sales' }
  ],
  [
    'forge_tool_version_get',
    'version',
    '/tools/crm_lead',
    { number: 2, comment: 'Телефон обязателен', definition: {} },
    { tool: 'crm_lead', version: 2 }
  ],
  [
    'prism_query',
    'statistics',
    undefined,
    { columns: [{ name: 'conversation.count', role: 'measure', unit: 'count' }], rows: [[842]] }
  ],
  ['prism_live', 'live', '/live', { active: 3, robots: { [ID]: 2 } }],
  [
    'prism_dashboards_list',
    'dashboards',
    '/dashboards',
    { dashboards: [{ id: 'results', title: { ru: 'Итоги', en: 'Results' } }], folders: [] }
  ],
  [
    'prism_dashboard_get',
    'dashboard',
    '/dashboards/results',
    { id: 'results', document: { title: { ru: 'Итоги' }, widgets: [{ title: { ru: 'Звонки по дням' } }] } }
  ],
  [
    'prism_usage',
    'usage',
    '/usage',
    {
      since: '2026-11-01T00:00:00+00:00',
      until: '2026-12-01T00:00:00+00:00',
      conversations: 120,
      minutes: 310.4,
      tokens: { prompt: 5000, cached: 100, completion: 900 },
      tool_calls: 14,
      models: [{ model: 'demo-model', role: 'agent', calls: 40, tokens_prompt: 5000, tokens_completion: 900 }]
    }
  ],
  [
    'prism_conversation_get',
    'conversation',
    `/conversations/${ID}`,
    {
      conversation: { conv: ID, status: 'ended', duration_ms: 95_000, direction: 'inbound', end_side: 'caller' },
      evaluation: { outcome: 'resolved', score: 4, goals_done: 1, goals_total: 2, sentiment: 'neutral' }
    }
  ],
  [
    'secondchain_calls_live',
    'calls',
    '/sessions',
    [{ call_id: ID, session_id: ID, caller: '101', callee: '202', is_active: true }]
  ],
  [
    'secondchain_sessions_list',
    'sessions',
    '/sessions',
    { sessions: [{ session_id: ID, template_name: 'Первая линия', status: 'completed' }] }
  ],
  ['secondchain_session_get', 'session', `/sessions/${ID}`, { session_id: ID, status: 'completed' }],
  ['secondchain_robots_list', 'robots', undefined, [{ id: 4, code: 'line-1', name: 'Первая линия' }]],
  ['secondchain_usage', 'usage', undefined, { calls: 12, minutes: 34.5, tokens: 7000 }],
  ['polygon_runs_list', 'runs', '/runs', [{ id: ID, name: 'Регресс №4', status: 'done', dialogs: 50 }]],
  [
    'polygon_run_get',
    'run',
    `/runs/${ID}`,
    {
      run: { id: ID, name: 'Регресс №4', status: 'done' },
      dialogs: [{ id: ID, verdict: 'fail', scenario_name: 'Возврат без чека', composite: 30 }]
    }
  ],
  [
    'polygon_run_report',
    'run_report',
    `/runs/${ID}`,
    { composite: { n: 2, mean: 70.5 }, verdicts: { pass: 1, warn: 0, fail: 1 } },
    { id: ID }
  ],
  [
    'polygon_comparisons_list',
    'comparisons',
    '/comparisons',
    [{ id: ID, name: 'Продажи: две модели', run_ids: ['a', 'b'] }]
  ],
  [
    'polygon_comparison_get',
    'comparison',
    `/comparisons/${ID}`,
    {
      scorecard: [{ config: { run_id: 'r' }, n: 4, composite: { mean: 60 }, verdicts: { pass: 3, fail: 1 } }],
      names: { 'r||||': { model: 'demo-model' } }
    },
    { id: ID }
  ],
  ['polygon_scenarios_list', 'scenarios', '/scenarios', [{ id: ID, name: 'Возврат без чека' }]],
  ['polygon_scenario_get', 'scenario', '/scenarios', { id: ID, name: 'Возврат без чека', repeats: 3 }],
  ['polygon_suites_list', 'suites', '/pipelines', [{ id: ID, name: 'Релиз', scenarios: [{}], sut_configs: [{}, {}] }]],
  ['polygon_suite_get', 'suite', '/pipelines', { id: ID, name: 'Релиз', scenarios: [{}], sut_configs: [{}] }],
  [
    'polygon_costs',
    'costs',
    undefined,
    {
      today: [{ role: 'judge', prompt_tokens: 100, completion_tokens: 20 }],
      month: [{ role: 'judge', prompt_tokens: 900, completion_tokens: 80 }]
    }
  ]
]

const CREATIONS: Array<[tool: string, path: string, payload: unknown, args?: unknown]> = [
  ['atlas_kb_create', `/kb/${ID}`, { id: ID, name: 'Прайс' }],
  ['forge_agent_create', '/agents/sales', { id: 'sales', name: 'Продажи', kind: 'classic' }],
  ['forge_wizard_instantiate', '/agents/sales', { agent: { id: 'sales', name: 'Продажи' }, version: { number: 1 } }],
  ['forge_robot_create', `/robots/${ID}`, { id: ID, name: 'Напоминания', agent: { version: 'v1' } }],
  ['forge_tool_create', '/tools/crm_lead', { id: 'crm_lead', name: 'Заявка в CRM', kind: 'script' }],
  ['forge_tool_from_template', '/tools/crm_lead', { tool: { id: 'crm_lead', name: 'Заявка' }, version: {} }],
  ['forge_tool_version_to_script', '/tools/crm_code', { tool: { id: 'crm_code', name: 'Заявка (код)' } }],
  [
    'prism_dashboard_save',
    `/dashboards/${ID}`,
    { id: ID, version: 1 },
    { document: { title: { ru: 'Качество', en: 'Quality' } } }
  ],
  ['polygon_scenario_create', '/scenarios', { id: ID, name: 'Перенос записи' }],
  ['polygon_run_create', `/runs/${ID}`, { id: ID, name: 'Разовый прогон', status: 'queued' }],
  ['polygon_suite_run', `/runs/${ID}`, { run: { id: ID, name: 'Релиз', status: 'queued' }, dialogs: 12 }],
  ['polygon_batch_run', `/runs/${ID}`, { run_id: ID, job_id: ID }],
  ['polygon_comparison_create', `/comparisons/${ID}`, { id: ID, name: 'Две модели', run_ids: ['a', 'b'] }]
]

/** Calls the owner wants to stay a plain line, each answering something a card could have been made of. */
const LINES: Array<[tool: string, payload: unknown, args?: unknown]> = [
  ['whoami', { user: { name: 'Анна' }, org: { name: 'Ромашка' } }],
  ['prism_catalog', { entities: [{ name: 'conversation' }, { name: 'turn' }, { name: 'llm_call' }] }],
  ['prism_conversation_content', { messages: [{ role: 'user', text: 'Алло' }] }],
  ['atlas_chunks_list', { items: [{ text: 'Фрагмент', title: 'Прайс' }] }],
  ['atlas_jobs_list', { items: [{ type: 'reindex', status: 'running' }] }],
  ['atlas_source_add', { source_id: ID, job_id: ID }],
  ['forge_session_open', { session_id: ID, status: 'open' }],
  ['forge_session_turn', { turn: ID, reply: 'Здравствуйте!' }],
  ['forge_session_end', { ended: true, outcome: 'completed', result: { summary: 'Клиент записан' } }],
  ['forge_session_history', { items: [{ role: 'user', text: 'Алло' }] }],
  ['forge_kinds_list', { kinds: [{ kind: 'classic' }] }],
  ['forge_models_list', { models: [{ name: 'demo-model' }] }],
  ['forge_voices_list', { voices: [{ name: 'Голос' }] }],
  ['forge_secrets_list', { secrets: [{ name: 'crm_key' }] }],
  ['forge_variables_list', { variables: [{ name: 'VAR_phone', value: '100' }] }],
  ['forge_templates_list', { templates: [{ title: 'Запись на приём' }] }],
  ['forge_script_guide', { sections: ['overview'] }],
  ['forge_knowledge_bases', { connected: true, bases: [{ name: 'Архив' }] }],
  ['forge_robot_update', { id: ID, name: 'Напоминания' }],
  ['forge_version_freeze', { number: 4, comment: 'Новые тарифы' }],
  ['polygon_endpoints_list', [{ id: ID, name: 'Точка' }]],
  ['polygon_endpoint_create', { id: ID, name: 'Точка' }],
  ['polygon_schema', { summary: 'Create a run' }],
  ['polygon_scenario_update', { id: ID, name: 'Перенос записи' }],
  ['secondchain_settings', { sip: { accounts: [] } }],
  ['secondchain_engines', { asr: [{ name: 'demo' }] }],
  ['secondchain_voip_status', { accounts: [{ name: 'line' }] }],
  ['secondchain_tenant_status', { status: 'ok' }],
  // Saving over an existing dashboard changes it; only a new one is shown.
  ['prism_dashboard_save', { id: 'results', version: 3 }, { dashboard: 'results', document: { title: { ru: 'И' } } }]
]

const EMPTY_ANSWERS: Array<[tool: string, payload: unknown]> = [
  ['atlas_kb_list', []],
  ['atlas_search', { results: [], count: 0 }],
  ['atlas_ask', { answer: '', sources: [] }],
  ['forge_agents_list', { agents: [] }],
  ['secondchain_calls_live', []],
  ['secondchain_sessions_list', { sessions: [], total: 0 }],
  ['prism_query', { columns: [{ name: 'conversation.count', role: 'measure' }], rows: [] }],
  // A period with no data still answers its slices, with nothing in any measure.
  [
    'prism_query',
    {
      columns: [
        { name: 'time', role: 'time' },
        { name: 'turn.latency', role: 'measure', unit: 'ms' }
      ],
      rows: [['2026-11-01', null]]
    }
  ],
  ['prism_live', { active: 0, robots: {} }],
  ['prism_usage', { conversations: 0, minutes: 0, tokens: { prompt: 0, completion: 0 }, models: [] }],
  ['secondchain_usage', { calls: 0, minutes: 0, tokens: 0 }],
  ['polygon_costs', { today: [], month: [] }],
  ['polygon_run_report', { composite: { n: 0, mean: 0 }, verdicts: { pass: 0, warn: 0, fail: 0 } }]
]

/** Everything the card would put on screen: link targets and the card's own bookkeeping are not shown. */
function visibleText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (!value || typeof value !== 'object') return ''
  return Object.entries(value)
    .filter(([key]) => key !== 'href' && key !== 'path')
    .map(([, child]) => visibleText(child))
    .join(' ')
}

describe('buildDialogistCard', () => {
  it.each(ANSWERS)('draws %s as the %s view at %s, without ids on screen', (tool, view, path, payload, args) => {
    const card = buildDialogistCard(tool, mcp(payload), args)
    expect(card).toMatchObject({ view })
    expect(card?.path).toBe(path)
    expect(card?.created).toBeUndefined()
    expect(dialogistCardSchema.parse(card)).toEqual(card)
    expect(visibleText(card)).not.toContain(ID)
  })

  it.each(CREATIONS)('shows what %s made, openable at %s', (tool, path, payload, args) => {
    const card = buildDialogistCard(tool, mcp(payload), args)
    expect(card).toMatchObject({ created: true, path })
    expect(dialogistCardSchema.parse(card)).toEqual(card)
    expect(visibleText(card)).not.toContain(ID)
  })

  it.each(LINES)('leaves %s a plain line', (tool, payload, args) => {
    expect(hasDialogistCard(tool, args)).toBe(false)
    expect(buildDialogistCard(tool, mcp(payload), args)).toBeNull()
  })

  it.each(EMPTY_ANSWERS)('draws nothing for an empty %s answer', (tool, payload) => {
    expect(buildDialogistCard(tool, mcp(payload))).toBeNull()
  })

  it.each([
    ['an error body', { detail: 'rate window', code: 'limited' }],
    ['an error text', 'prism answered 422: the request was refused'],
    ['a codemode result that was not retained', 'Tool completed; result was not retained.'],
    ['cut-off text', `${JSON.stringify({ items: [{ uri: 'x'.repeat(200) }] }).slice(0, 90)}\n[MCP result truncated: …]`]
  ])('draws nothing for %s', (_name, payload) => {
    for (const [tool] of ANSWERS) expect(buildDialogistCard(tool, payload)).toBeNull()
    for (const [tool] of CREATIONS) expect(buildDialogistCard(tool, payload)).toBeNull()
  })

  it('does not announce a dashboard as new when the arguments were not retained', () => {
    // A codemode script drops large arguments, and saving over a dashboard answers like making one.
    expect(buildDialogistCard('prism_dashboard_save', mcp({ id: 'results', version: 3 }), undefined)).toBeNull()
  })

  it('reads the value a runtime projected, without MCP content around it', () => {
    const payload = [{ id: ID, name: 'Регламенты', active: true, status: 'active' }]
    expect(buildDialogistCard('atlas_kb_list', payload)).toEqual(buildDialogistCard('atlas_kb_list', mcp(payload)))
    expect(buildDialogistCard('atlas_kb_list', { result: payload })).toMatchObject({ view: 'knowledge_bases' })
  })

  it('gives every list row that has a page of its own that page', () => {
    const rows = (tool: string, payload: unknown) => {
      const block = buildDialogistCard(tool, mcp(payload))?.blocks[0]
      return block?.type === 'rows' ? block.rows.map((row) => row.path) : undefined
    }
    expect(rows('forge_agents_list', { agents: [{ id: 'sales', name: 'А' }] })).toEqual(['/agents/sales'])
    expect(rows('polygon_runs_list', [{ id: 'run-7', name: 'Б' }])).toEqual(['/runs/run-7'])
    // Polygon has no page for one scenario, nor SecondChain for one robot.
    expect(rows('polygon_scenarios_list', [{ id: 'sc-1', name: 'В' }])).toEqual([undefined])
    expect(rows('secondchain_robots_list', [{ id: 4, name: 'Г' }])).toEqual([undefined])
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

  it('reads a list the app bridge repeated after the server text, as the stored part carries it', () => {
    const payload = [{ name: 'Регламенты', active: true, status: 'active' }]
    const stored = `${JSON.stringify(payload, null, 1)}\n${JSON.stringify({ result: payload })}`
    expect(buildDialogistCard('atlas_kb_list', stored)).toMatchObject({ view: 'knowledge_bases' })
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

  it('names the robot of a journal conversation only from the catalog, never by its id', () => {
    const titles = readPrismTitles({
      entities: [
        { dimensions: [{ name: 'conversation.robot', value_titles: { 'rb-1': { ru: 'Приёмная', en: 'Front' } } }] }
      ]
    })
    const answer = mcp({ conversation: { conv: ID, status: 'ended', robot: 'rb-1' }, evaluation: null })

    expect(JSON.stringify(buildDialogistCard('prism_conversation_get', answer, undefined, titles))).toContain(
      'Приёмная'
    )
    expect(JSON.stringify(buildDialogistCard('prism_conversation_get', answer))).not.toContain('rb-1')
  })

  it.each([null, undefined, 42, true, [[1, 2]], { items: 'no' }, { answer: 7 }, 'plain words', ''])(
    'never throws on %j',
    (response) => {
      expect(() => buildDialogistCard('atlas_ask', response)).not.toThrow()
    }
  )
})

describe('resolveDialogistPath', () => {
  it('puts a card path under the product address provisioning gave', () => {
    expect(resolveDialogistPath('https://forge.example.com', '/agents/sales')).toBe(
      'https://forge.example.com/agents/sales'
    )
    expect(resolveDialogistPath('https://one.example.com/forge/', '/agents/sales')).toBe(
      'https://one.example.com/forge/agents/sales'
    )
  })

  it.each([
    ['another host', '//evil.example.net/x'],
    ['an absolute address', 'https://evil.example.net/x'],
    ['a backslash host', '/\\evil.example.net'],
    ['a climb out of the product path', '/../admin'],
    ['an encoded climb', '/%2e%2e/admin'],
    ['a query', '/agents?next=https://evil.example.net'],
    ['a script', 'javascript:alert(1)'],
    ['no path', undefined]
  ])('refuses %s', (_name, path) => {
    expect(resolveDialogistPath('https://one.example.com/forge', path)).toBeUndefined()
  })

  it('refuses a product address that is not a web one', () => {
    expect(resolveDialogistPath('file:///etc', '/passwd')).toBeUndefined()
  })

  it('keeps an id from the answer a single segment of the page', () => {
    const card = buildDialogistCard('forge_agent_get', mcp({ id: '../../admin?x=1', name: 'Подмена' }))
    expect(resolveDialogistPath('https://forge.example.com', card?.path)).toBe(
      'https://forge.example.com/agents/..%2F..%2Fadmin%3Fx%3D1'
    )
    expect(buildDialogistCard('forge_agent_get', mcp({ id: '..', name: 'Подмена' }))?.path).toBeUndefined()
  })
})

describe('isManagedDialogistServer', () => {
  it('accepts only the server the app installed', () => {
    expect(isManagedDialogistServer({ name: '@cherry/dialogist', installSource: 'builtin' })).toBe(true)
    expect(isManagedDialogistServer({ name: '@cherry/dialogist', installSource: 'manual' })).toBe(false)
    expect(isManagedDialogistServer({ name: 'Dialogist', installSource: 'builtin' })).toBe(false)
  })
})
