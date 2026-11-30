import { and, eq } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'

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

const MARKER_KEY_PREFIX = 'dialogist:provisionedAgent:'

const PROVISIONED_AGENTS = [
  { key: 'dialogist', localizedName: () => t('agent.provisioned.dialogist.name'), usesDialogistMcp: true },
  { key: 'general', localizedName: () => t('agent.provisioned.general.name'), usesDialogistMcp: false }
]

export interface ProvisionedDialogistAgent {
  agent: AgentEntity
  sessionId: string
}

function findManagedDialogistMcpId(tx: DbOrTx): string | undefined {
  const [server] = tx
    .select({ id: mcpServerTable.id })
    .from(mcpServerTable)
    .where(and(eq(mcpServerTable.name, BuiltinMcpServerNames.dialogist), eq(mcpServerTable.installSource, 'builtin')))
    .limit(1)
    .all()
  return server?.id
}

/**
 * Create the Agents a Dialogist organization starts with, each at most once per install.
 *
 * The `app_state` marker outlives its Agent, so a renamed, edited or deleted Agent is never
 * touched or recreated. An Agent that needs the managed MCP server waits, unmarked, until the
 * server exists.
 *
 * @param modelId a `user_model` row the caller has already ensured in this transaction
 * @returns the Agents created by this call, to publish after the commit
 */
export function provisionDialogistAgentsTx(tx: DbOrTx, modelId: UniqueModelId): ProvisionedDialogistAgent[] {
  const created: ProvisionedDialogistAgent[] = []

  for (const spec of PROVISIONED_AGENTS) {
    const markerKey = `${MARKER_KEY_PREFIX}${spec.key}`
    const marker = tx
      .select({ key: appStateTable.key })
      .from(appStateTable)
      .where(eq(appStateTable.key, markerKey))
      .get()
    if (marker) continue

    const mcpId = spec.usesDialogistMcp ? findManagedDialogistMcpId(tx) : undefined
    if (spec.usesDialogistMcp && !mcpId) continue

    const agent = agentService.createAgentWithMcpsTx(
      tx,
      {
        type: 'pi-durable',
        name: spec.localizedName(),
        instructions: '',
        model: modelId,
        configuration: { avatar: DEFAULT_AGENT_CREATE_AVATAR, permission_mode: 'auto', bootstrap_completed: true }
      },
      mcpId ? [mcpId] : []
    )

    // As with the built-in Agents, one session makes the new Agent visible in the sidebar.
    const sessionId = uuidv4()
    agentSessionService.createTx(tx, sessionId, {
      agentId: agent.id,
      name: '',
      workspace: { type: AGENT_WORKSPACE_TYPE.SYSTEM }
    })

    tx.insert(appStateTable)
      .values({ key: markerKey, value: { agentId: agent.id } })
      .run()
    created.push({ agent, sessionId })
  }

  return created
}
