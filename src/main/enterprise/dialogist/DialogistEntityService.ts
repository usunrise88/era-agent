import { SdkHttpError, UnauthorizedError } from '@modelcontextprotocol/client'

import { application } from '@application'
import { agentService } from '@data/services/AgentService'
import { mcpServerService } from '@data/services/McpServerService'
import { loggerService } from '@logger'
import { McpConfigurationError } from '@main/ai/mcp/failureFacts'
import {
  type DialogistEntityList,
  type DialogistMentionType,
  type DialogistStarterId,
  isManagedDialogistServer,
  pickDialogistStarters,
  readDialogistEntities
} from '@shared/ai/dialogist'
import type { McpServer } from '@shared/data/types/mcpServer'
import { getActiveBrand } from '@shared/utils/brand'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

import { readProvisionedDialogistAgentId } from './provisionDialogistAgent'

const logger = loggerService.withContext('DialogistEntityService')

/** The read-only list tool behind each type. */
const LIST_TOOLS: Record<DialogistMentionType, string> = {
  knowledge_base: 'atlas_kb_list',
  robot: 'forge_robots_list',
  agent: 'forge_agents_list',
  instrument: 'forge_tools_list'
}

/** A list this young is served as is; an older one is served and asked for again behind the answer. */
export const DIALOGIST_LIST_FRESH_MS = 30_000
export const DIALOGIST_LIST_KEEP_MS = 10 * 60_000
/** The `@` menu waits no longer than this; a late answer still fills the cache. */
export const DIALOGIST_LIST_TIMEOUT_MS = 8_000

const REFUSED = /\b403\b|forbidden|permission|no right|no access/i

const failure = (status: Exclude<DialogistEntityList['status'], 'ok'>): DialogistEntityList => ({
  status,
  entities: []
})

function classify(error: unknown): Exclude<DialogistEntityList['status'], 'ok'> {
  for (let cause = error, depth = 0; cause && depth < 5; cause = (cause as Error).cause, depth++) {
    if (UnauthorizedError.isInstance(cause)) return 'unauthorized'
    if (SdkHttpError.isInstance(cause) && cause.status === 401) return 'unauthorized'
    if (SdkHttpError.isInstance(cause) && cause.status === 403) return 'forbidden'
    // The list tool is switched off in the server's settings; a switched-off server is caught earlier.
    if (cause instanceof McpConfigurationError) return 'forbidden'
  }
  return 'error'
}

/**
 * What the app reads through the managed Dialogist MCP server on a person's behalf: the objects the
 * `@` menu can mention and the starter questions. The connection, organization and rights are the
 * agent's own. It only reads, and a background connection never opens a sign-in window.
 */
export class DialogistEntityService {
  private readonly cache = new Map<string, { at: number; list: DialogistEntityList }>()
  private readonly pending = new Map<string, Promise<DialogistEntityList>>()

  public async list(type: DialogistMentionType): Promise<DialogistEntityList> {
    const server = this.findServer()
    if (!server) return failure('unavailable')

    // Another person or organization must never see the names the previous one listed.
    const state = application.getOptional('DialogistAuthService')?.getState()
    const key = [server.id, state?.provisioning?.profile.sub, state?.activeOrgId, type].join('|')
    const cached = this.cache.get(key)
    const age = cached ? Date.now() - cached.at : Infinity
    if (cached && age < DIALOGIST_LIST_FRESH_MS) return cached.list

    const request = this.pending.get(key) ?? this.refresh(server.id, type, key)
    if (cached && age < DIALOGIST_LIST_KEEP_MS) return cached.list

    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<DialogistEntityList>((resolve) => {
      timer = setTimeout(() => resolve(failure('error')), DIALOGIST_LIST_TIMEOUT_MS)
    })
    return Promise.race([request, deadline]).finally(() => clearTimeout(timer))
  }

  /** Only the provisioned Dialogist Agent has them, and only while it keeps the server. */
  public async listStarters(agentId: string): Promise<{ serverId: string | null; starters: DialogistStarterId[] }> {
    const none = { serverId: null, starters: [] }
    const server = this.findServer()
    if (!server || agentId !== readProvisionedDialogistAgentId()) return none
    if (application.getOptional('DialogistAuthService')?.getState().phase !== 'signed-in') return none
    if (!agentService.getAgent(agentId)?.mcps?.includes(server.id)) return none
    try {
      const tools = await application.get('McpRuntimeService').listTools(server.id)
      const names = tools.map((tool) => tool.name).filter((name) => !server.disabledTools?.includes(name))
      return { serverId: server.id, starters: pickDialogistStarters(names) }
    } catch (error) {
      logger.warn('Failed to list Dialogist starter questions', { error })
      return { serverId: server.id, starters: [] }
    }
  }

  private findServer(): McpServer | undefined {
    if (!getActiveBrand().features.dialogistAuth) return undefined
    const server = mcpServerService.findByIdOrName(BuiltinMcpServerNames.dialogist)
    return server?.isActive && isManagedDialogistServer(server) ? server : undefined
  }

  private refresh(serverId: string, type: DialogistMentionType, key: string): Promise<DialogistEntityList> {
    const request = this.fetch(serverId, type)
      .then((list) => {
        if (list.status === 'ok') this.cache.set(key, { at: Date.now(), list })
        // A network failure keeps the old names; a lost sign-in or right drops them.
        else if (list.status !== 'error') this.cache.delete(key)
        return list
      })
      .finally(() => this.pending.delete(key))
    this.pending.set(key, request)
    return request
  }

  private async fetch(serverId: string, type: DialogistMentionType): Promise<DialogistEntityList> {
    try {
      const runtime = application.get('McpRuntimeService')
      const name = LIST_TOOLS[type]
      // The server only offers the tools this connection has the rights for.
      const tools = await runtime.listTools(serverId)
      if (!tools.some((tool) => tool.name === name)) return failure('forbidden')

      const result = await runtime.callTool({ serverId, name, args: {} })
      const answer = result.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('')
      if (result.isError) {
        logger.warn('Dialogist refused to list entities', { type, answer: answer.slice(0, 200) })
        return failure(REFUSED.test(answer) ? 'forbidden' : 'error')
      }
      const entities = readDialogistEntities(type, result.structuredContent ?? JSON.parse(answer))
      return entities ? { status: 'ok', entities } : failure('error')
    } catch (error) {
      logger.warn('Failed to list Dialogist entities', { type, error })
      return failure(classify(error))
    }
  }
}

export const dialogistEntityService = new DialogistEntityService()
