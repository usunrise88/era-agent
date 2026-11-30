import type { DialogistProduct } from './card'

export type DialogistStarterProduct = Exclude<DialogistProduct, 'platform'>

interface Starter {
  id: string
  product: DialogistStarterProduct
  /** The read tool that answers it. The server lists only what the connection has the rights for. */
  tool: string
}

const STARTERS = [
  { id: 'prism_week', product: 'prism', tool: 'prism_query' },
  { id: 'prism_outcomes', product: 'prism', tool: 'prism_query' },
  { id: 'prism_busiest_robots', product: 'prism', tool: 'prism_query' },
  { id: 'prism_live', product: 'prism', tool: 'prism_live' },
  { id: 'secondchain_calls_now', product: 'secondchain', tool: 'secondchain_calls_live' },
  { id: 'secondchain_health', product: 'secondchain', tool: 'secondchain_tenant_status' },
  { id: 'secondchain_limits', product: 'secondchain', tool: 'secondchain_usage' },
  { id: 'secondchain_failed', product: 'secondchain', tool: 'secondchain_sessions_list' },
  { id: 'forge_agents', product: 'forge', tool: 'forge_agents_list' },
  { id: 'forge_robots', product: 'forge', tool: 'forge_robots_list' },
  { id: 'forge_tools', product: 'forge', tool: 'forge_tools_list' },
  { id: 'forge_lint', product: 'forge', tool: 'forge_lint' },
  { id: 'atlas_bases', product: 'atlas', tool: 'atlas_kb_list' },
  { id: 'atlas_contents', product: 'atlas', tool: 'atlas_sources_list' },
  { id: 'atlas_errors', product: 'atlas', tool: 'atlas_jobs_list' },
  { id: 'atlas_topics', product: 'atlas', tool: 'atlas_search' },
  { id: 'polygon_runs', product: 'polygon', tool: 'polygon_runs_list' },
  { id: 'polygon_scenarios', product: 'polygon', tool: 'polygon_scenarios_list' },
  { id: 'polygon_failures', product: 'polygon', tool: 'polygon_run_report' },
  { id: 'polygon_suites', product: 'polygon', tool: 'polygon_suites_list' }
] as const satisfies readonly Starter[]

export type DialogistStarterId = (typeof STARTERS)[number]['id']

export interface DialogistStarter extends Starter {
  id: DialogistStarterId
}

export const DIALOGIST_STARTERS: readonly DialogistStarter[] = STARTERS

export const DIALOGIST_STARTER_LIMIT = 6

/**
 * Up to six questions the listed tools can answer, taken in turn from each product so that none
 * crowds the others out. Returned grouped by product.
 */
export function pickDialogistStarters(toolNames: Iterable<string>): DialogistStarterId[] {
  const tools = new Set(toolNames)
  const queues = new Map<DialogistStarterProduct, DialogistStarter[]>()
  for (const starter of DIALOGIST_STARTERS) {
    if (!tools.has(starter.tool)) continue
    queues.set(starter.product, [...(queues.get(starter.product) ?? []), starter])
  }

  const picked = new Set<DialogistStarterId>()
  for (let round = 0; picked.size < DIALOGIST_STARTER_LIMIT; round++) {
    const next = [...queues.values()].flatMap((queue) => queue[round] ?? [])
    if (!next.length) break
    for (const starter of next.slice(0, DIALOGIST_STARTER_LIMIT - picked.size)) picked.add(starter.id)
  }
  return DIALOGIST_STARTERS.filter((starter) => picked.has(starter.id)).map((starter) => starter.id)
}
