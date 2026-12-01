import { isMcpContentBlock } from '@shared/utils/mcp'

import { atlasViews } from './atlas'
import type { DialogistBlock, DialogistCard, DialogistFact, DialogistProduct, DialogistView } from './card'
import { forgeViews } from './forge'
import { polygonViews } from './polygon'
import { prismViews } from './prism'
import { record } from './read'
import { secondchainViews } from './secondchain'
import type { PrismTitles, ViewBuilder } from './views'

/**
 * The card must stay small: a codemode call keeps a nested result only up to 64 KB, next to the
 * model's copy of the text, and the tool part travels to the renderer inline.
 */
export const DIALOGIST_CARD_MAX_BYTES = 16 * 1024
const MAX_ENTRIES: Record<string, number> = { rows: 100, passages: 20, table: 100, sources: 20 }

interface CardTool {
  view: DialogistView
  build: ViewBuilder
  /** The call makes the object its card shows. */
  creates?: boolean
}

const shows = (view: DialogistView, build: ViewBuilder): CardTool => ({ view, build })
const creates = (view: DialogistView, build: ViewBuilder): CardTool => ({ view, build, creates: true })

/**
 * Every call that gets a card: an answer a person acts on, or an object the call made. All other tools
 * (working steps, reference lists, test conversations, changes) stay the plain line of a tool call.
 */
const CARD_TOOLS: Record<string, CardTool> = {
  atlas_ask: shows('answer', atlasViews.answer),
  atlas_kb_create: creates('knowledge_base', atlasViews.createdKnowledgeBase),
  atlas_kb_get: shows('knowledge_base', atlasViews.knowledgeBase),
  atlas_kb_list: shows('knowledge_bases', atlasViews.knowledgeBases),
  atlas_search: shows('passages', atlasViews.search),
  atlas_sources_list: shows('sources', atlasViews.sources),
  forge_agent_create: creates('agent', forgeViews.createdAgent),
  forge_agent_get: shows('agent', forgeViews.agent),
  forge_agents_list: shows('agents', forgeViews.agents),
  forge_robot_create: creates('robot', forgeViews.createdRobot),
  forge_robot_get: shows('robot', forgeViews.robot),
  forge_robots_list: shows('robots', forgeViews.robots),
  forge_tool_create: creates('tool', forgeViews.createdTool),
  forge_tool_from_template: creates('tool', forgeViews.createdTool),
  forge_tool_get: shows('tool', forgeViews.tool),
  forge_tool_version_get: shows('version', forgeViews.version),
  forge_tool_version_to_script: creates('tool', forgeViews.createdTool),
  forge_tool_versions_list: shows('versions', forgeViews.versions),
  forge_tools_list: shows('tools', forgeViews.tools),
  forge_version_get: shows('version', forgeViews.version),
  forge_versions_list: shows('versions', forgeViews.versions),
  forge_wizard_instantiate: creates('agent', forgeViews.createdAgent),
  polygon_batch_run: creates('run', polygonViews.createdRun),
  polygon_comparison_create: creates('comparison', polygonViews.createdComparison),
  polygon_comparison_get: shows('comparison', polygonViews.comparison),
  polygon_comparisons_list: shows('comparisons', polygonViews.comparisons),
  polygon_costs: shows('costs', polygonViews.costs),
  polygon_run_create: creates('run', polygonViews.createdRun),
  polygon_run_get: shows('run', polygonViews.run),
  polygon_run_report: shows('run_report', polygonViews.report),
  polygon_runs_list: shows('runs', polygonViews.runs),
  polygon_scenario_create: creates('scenario', polygonViews.createdScenario),
  polygon_scenario_get: shows('scenario', polygonViews.scenario),
  polygon_scenarios_list: shows('scenarios', polygonViews.scenarios),
  polygon_suite_get: shows('suite', polygonViews.suite),
  polygon_suite_run: creates('run', polygonViews.createdRun),
  polygon_suites_list: shows('suites', polygonViews.suites),
  prism_conversation_get: shows('conversation', prismViews.conversation),
  prism_dashboard_get: shows('dashboard', prismViews.dashboard),
  prism_dashboard_save: creates('dashboard', prismViews.createdDashboard),
  prism_dashboards_list: shows('dashboards', prismViews.dashboards),
  prism_live: shows('live', prismViews.live),
  prism_query: shows('statistics', prismViews.statistics),
  prism_usage: shows('usage', prismViews.usage),
  secondchain_calls_live: shows('calls', secondchainViews.calls),
  secondchain_robots_list: shows('robots', secondchainViews.robots),
  secondchain_session_get: shows('session', secondchainViews.session),
  secondchain_sessions_list: shows('sessions', secondchainViews.sessions),
  secondchain_usage: shows('usage', secondchainViews.usage)
}

function cardTool(toolName: string, args: unknown): CardTool | undefined {
  // Saving over a dashboard that exists is a change to it, not a new one.
  if (toolName === 'prism_dashboard_save' && record(args)?.dashboard) return undefined
  return Object.hasOwn(CARD_TOOLS, toolName) ? CARD_TOOLS[toolName] : undefined
}

/** Whether a call may be drawn as a card at all, whatever an earlier version stored with its message. */
export function hasDialogistCard(toolName: string, args?: unknown): boolean {
  return !!cardTool(toolName, args)
}

function parseJson(value: string): { parsed: unknown } | undefined {
  try {
    return { parsed: unwrapResult(JSON.parse(value)) }
  } catch {
    return undefined
  }
}

/** The app's bridge appends the structured result as one more line when the server's text differs from it. */
function parseText(value: string): unknown {
  const whole = parseJson(value)
  if (whole) return whole.parsed
  const last = value.slice(value.lastIndexOf('\n') + 1)
  return (last.startsWith('{') ? parseJson(last)?.parsed : undefined) ?? value
}

/** The server wraps a bare array or value as `{result: …}` in its structured content. */
function unwrapResult(value: unknown): unknown {
  const object = record(value)
  const keys = object && Object.keys(object)
  return keys?.length === 1 && keys[0] === 'result' ? object!.result : value
}

/**
 * The tool's own answer out of whatever carries it: an MCP result, its content blocks, JSON text,
 * or the already parsed value a runtime projected.
 */
export function readDialogistPayload(response: unknown): unknown {
  if (typeof response === 'string') return parseText(response)
  const blocks = Array.isArray(response) ? response : record(response)?.content
  if (Array.isArray(blocks) && blocks.length && blocks.every(isMcpContentBlock)) {
    const structured = record(response)?.structuredContent
    if (structured !== undefined) return unwrapResult(structured)
    return parseText(blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n'))
  }
  return unwrapResult(response)
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

function entriesOf(block: DialogistBlock): unknown[] | undefined {
  if (block.type === 'rows' || block.type === 'table') return block.rows
  if (block.type === 'passages') return block.items
  if (block.type === 'answer') return block.sources
  return undefined
}

/** Caps every list, then drops entries from the longest one until the card fits; `more` counts them. */
function bounded(card: DialogistCard): DialogistCard | null {
  const blocks = card.blocks.map((block) => ({ ...block }))
  const drop = (block: DialogistBlock, keep: number) => {
    const entries = entriesOf(block)
    if (!entries || entries.length <= keep) return
    const removed = entries.length - keep
    if (block.type === 'rows' || block.type === 'table') block.rows = block.rows.slice(0, keep)
    if (block.type === 'passages') block.items = block.items.slice(0, keep)
    // An answer's sources are numbered by its text, so a dropped one is not counted separately.
    if (block.type === 'answer') block.sources = block.sources.slice(0, keep)
    else (block as { more?: number }).more = ((block as { more?: number }).more ?? 0) + removed
  }
  for (const block of blocks) drop(block, MAX_ENTRIES[block.type === 'answer' ? 'sources' : block.type] ?? Infinity)
  const result = { ...card, blocks }
  while (bytes(result) > DIALOGIST_CARD_MAX_BYTES) {
    const longest = blocks.reduce<DialogistBlock | undefined>((found, block) => {
      return (entriesOf(block)?.length ?? 0) > (found ? entriesOf(found)!.length : 1) ? block : found
    }, undefined)
    if (!longest) return null
    drop(longest, Math.floor(entriesOf(longest)!.length * 0.8))
  }
  return result
}

const isBlank = (value: DialogistFact) => value.kind === 'text' && value.text === '—'

function saysSomething(block: DialogistBlock): boolean {
  switch (block.type) {
    case 'answer':
      return !!block.text
    case 'rows':
      return block.rows.length > 0
    case 'passages':
      return block.items.length > 0
    case 'stats':
    case 'fields':
      return block.items.some((item) => !isBlank(item.value))
    case 'table':
      return block.rows.some((cells) => cells.some((cell) => !isBlank(cell)))
    case 'outcomes':
      return block.passed + block.warned + block.failed > 0
  }
}

/** An empty answer gets no card; a made object is news by its name or its page alone. */
export function isDialogistCardShown(card: DialogistCard): boolean {
  return card.created ? !!(card.subject || card.path || card.blocks.length) : card.blocks.some(saysSomething)
}

/**
 * The card for one successful Dialogist call, or none. The caller has already checked that the tool belongs
 * to the managed server; this never throws, so a surprising payload cannot break a message or a tool call.
 */
export function buildDialogistCard(
  toolName: string,
  response: unknown,
  args?: unknown,
  titles?: PrismTitles
): DialogistCard | null {
  const tool = cardTool(toolName, args)
  if (!tool) return null
  try {
    const body = tool.build(readDialogistPayload(response), record(args), titles)
    if (!body) return null
    // Absent values are dropped: a stored card and one built again must be the same object.
    const { subject, path, ...rest } = body
    const card = bounded({
      v: 1,
      product: toolName.slice(0, toolName.indexOf('_')) as DialogistProduct,
      view: tool.view,
      ...(tool.creates && { created: true }),
      ...(subject && { subject }),
      ...(path && { path }),
      ...rest
    })
    return card && isDialogistCardShown(card) ? card : null
  } catch {
    return null
  }
}
