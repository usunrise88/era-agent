import { and, eq } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'

import { application } from '@application'
import { appStateTable } from '@data/db/schemas/appState'
import { mcpServerTable } from '@data/db/schemas/mcpServer'
import type { DbOrTx } from '@data/db/types'
import { agentService } from '@data/services/AgentService'
import { agentSessionService } from '@data/services/AgentSessionService'
import { t } from '@main/i18n'
import { DEFAULT_AGENT_CREATE_AVATAR } from '@shared/ai/agentCreateCommand'
import type { AgentEntity } from '@shared/data/api/schemas/agents'
import { AGENT_WORKSPACE_TYPE } from '@shared/data/api/schemas/agentWorkspaces'
import type { UniqueModelId } from '@shared/data/types/model'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

const MARKER_KEY = 'dialogist:provisionedAgent'

/** The Agent provisioning created, whatever it has been renamed to since. */
export function readProvisionedDialogistAgentId(): string | undefined {
  const marker = application
    .get('DbService')
    .getDb()
    .select({ value: appStateTable.value })
    .from(appStateTable)
    .where(eq(appStateTable.key, MARKER_KEY))
    .get()
  return (marker?.value as { agentId?: string } | undefined)?.agentId
}

export interface ProvisionedDialogistAgent {
  agent: AgentEntity
  sessionId: string
}

/**
 * Create the Dialogist Agent, bound to the managed Dialogist MCP server, at most once per install.
 *
 * The `app_state` marker outlives the Agent, so a renamed, edited or deleted Agent is never
 * touched or recreated. Without the managed server nothing is created or marked, so a later
 * call can still create it.
 *
 * @param modelId a `user_model` row the caller has already ensured in this transaction
 * @returns the Agent created by this call, to publish after the commit
 */
export function provisionDialogistAgentTx(tx: DbOrTx, modelId: UniqueModelId): ProvisionedDialogistAgent | null {
  const marker = tx
    .select({ key: appStateTable.key })
    .from(appStateTable)
    .where(eq(appStateTable.key, MARKER_KEY))
    .get()
  if (marker) return null

  const server = tx
    .select({ id: mcpServerTable.id })
    .from(mcpServerTable)
    .where(and(eq(mcpServerTable.name, BuiltinMcpServerNames.dialogist), eq(mcpServerTable.installSource, 'builtin')))
    .get()
  if (!server) return null

  const agent = agentService.createAgentWithMcpsTx(
    tx,
    {
      type: 'pi-durable',
      name: t('agent.provisioned.dialogist.name'),
      instructions: '',
      model: modelId,
      configuration: { avatar: DEFAULT_AGENT_CREATE_AVATAR, permission_mode: 'auto', bootstrap_completed: true }
    },
    [server.id]
  )

  // As with the built-in Agents, one session makes the new Agent visible in the sidebar.
  const sessionId = uuidv4()
  agentSessionService.createTx(tx, sessionId, {
    agentId: agent.id,
    name: '',
    workspace: { type: AGENT_WORKSPACE_TYPE.SYSTEM }
  })

  tx.insert(appStateTable)
    .values({ key: MARKER_KEY, value: { agentId: agent.id } })
    .run()
  return { agent, sessionId }
}
