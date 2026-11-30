import { isMcpContentBlock } from '@shared/utils/mcp'

import { atlasViews } from './atlas'
import type { DialogistBlock, DialogistCard, DialogistProduct, DialogistView } from './card'
import { forgeViews, sessionEnd } from './forge'
import { genericView } from './generic'
import { platformViews } from './platform'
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

const VIEWS: Record<string, [DialogistView, ViewBuilder]> = {
  whoami: ['account', platformViews.account],
  atlas_ask: ['answer', atlasViews.answer],
  atlas_chunks_list: ['chunks', atlasViews.chunks],
  atlas_jobs_list: ['jobs', atlasViews.jobs],
  atlas_kb_get: ['knowledge_base', atlasViews.knowledge_base],
  atlas_kb_list: ['knowledge_bases', atlasViews.knowledge_bases],
  atlas_search: ['passages', atlasViews.passages],
  atlas_sources_list: ['sources', atlasViews.sources],
  forge_agent_get: ['agent', forgeViews.agent],
  forge_agents_list: ['agents', forgeViews.agents],
  forge_kinds_list: ['agent_kinds', forgeViews.agentKinds],
  forge_knowledge_bases: ['knowledge_bases', atlasViews.knowledge_bases],
  forge_robot_get: ['robot', forgeViews.robot],
  forge_robots_list: ['robots', forgeViews.robots],
  forge_session_end: ['result', sessionEnd],
  forge_session_turn: ['test_reply', forgeViews.test_reply],
  forge_tool_versions_list: ['versions', forgeViews.versions],
  forge_version_get: ['version', forgeViews.version],
  forge_versions_list: ['versions', forgeViews.versions],
  polygon_comparison_get: ['comparison', polygonViews.comparison],
  polygon_run_get: ['run', polygonViews.run],
  polygon_run_report: ['run_report', polygonViews.run_report],
  polygon_runs_list: ['runs', polygonViews.runs],
  prism_live: ['live', prismViews.live],
  prism_query: ['statistics', prismViews.statistics],
  secondchain_calls_live: ['calls', secondchainViews.calls],
  secondchain_robots_list: ['robots', secondchainViews.robots],
  secondchain_session_get: ['session', secondchainViews.session],
  secondchain_sessions_list: ['sessions', secondchainViews.sessions]
}

/** Reference lists drawn by the neutral view, under the name of what they list. */
const LIST_TITLES: Record<string, DialogistView> = {
  forge_models_list: 'models',
  forge_secrets_list: 'secrets',
  forge_templates_list: 'templates',
  forge_tool_templates_list: 'templates',
  forge_tools_list: 'tools',
  forge_variables_list: 'variables',
  forge_voices_list: 'voices',
  polygon_comparisons_list: 'comparisons',
  polygon_endpoints_list: 'endpoints',
  polygon_prompts_list: 'prompts',
  polygon_scenarios_list: 'scenarios',
  polygon_suites_list: 'suites',
  prism_dashboards_list: 'dashboards'
}

const PRODUCTS: DialogistProduct[] = ['atlas', 'forge', 'polygon', 'prism', 'secondchain']

/** What a call is about before it has answered: the header of the running and failed states. */
export function describeDialogistTool(toolName: string): { product: DialogistProduct; view: DialogistView } {
  return {
    product: PRODUCTS.find((product) => toolName.startsWith(`${product}_`)) ?? 'platform',
    view: VIEWS[toolName]?.[0] ?? LIST_TITLES[toolName] ?? 'result'
  }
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

/** A cut-off JSON text says nothing reliable; the card points to the raw result instead. */
const isBrokenJson = (payload: unknown) => typeof payload === 'string' && /^\s*[[{]/.test(payload)

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

function entriesOf(block: DialogistBlock): unknown[] | undefined {
  if (block.type === 'rows' || block.type === 'table') return block.rows
  if (block.type === 'passages') return block.items
  if (block.type === 'answer') return block.sources
  return undefined
}

/** Caps every list, then drops entries from the longest one until the card fits; `more` counts them. */
function bounded(card: DialogistCard): DialogistCard {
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
    if (!longest) return { ...card, blocks: [{ type: 'message', message: 'raw_only' }] }
    drop(longest, Math.floor(entriesOf(longest)!.length * 0.8))
  }
  return result
}

/**
 * The card for one successful Dialogist call. The caller has already checked that the tool belongs to
 * the managed server; this never throws, so a surprising payload cannot break a message or a tool call.
 */
export function buildDialogistCard(
  toolName: string,
  response: unknown,
  args?: unknown,
  titles?: PrismTitles
): DialogistCard | null {
  const { product, view } = describeDialogistTool(toolName)
  const payload = readDialogistPayload(response)
  if (payload === undefined || payload === null) return null
  const base = { v: 1 as const, product }
  if (isBrokenJson(payload)) return { ...base, view, blocks: [{ type: 'message', message: 'raw_only' }] }
  const specific = VIEWS[toolName]?.[1]
  try {
    const body = specific?.(payload, record(args), titles)
    if (body) return bounded({ ...base, view, ...body })
    const fallback = genericView(payload, record(args))
    return fallback ? bounded({ ...base, view: LIST_TITLES[toolName] ?? 'result', ...fallback }) : null
  } catch {
    return null
  }
}
