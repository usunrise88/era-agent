import { primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

import { createUpdateTimestamps } from './_columnHelpers'
import { agentTable } from './agent'
import { assistantTable } from './assistant'
import { mcpServerTable } from './mcpServer'

// NOTE: assistant-model relationship is 1:1 (default model) stored as assistant.modelId.
// Multi-model selector list is ephemeral UI state stored in persist-cache.

/**
 * Assistant-McpServer junction table
 *
 * Associates assistants with MCP servers.
 * Both sides CASCADE: deleting either removes the association.
 */
export const assistantMcpServerTable = sqliteTable(
  'assistant_mcp_server',
  {
    assistantId: text()
      .notNull()
      .references(() => assistantTable.id, { onDelete: 'cascade' }),
    mcpServerId: text()
      .notNull()
      .references(() => mcpServerTable.id, { onDelete: 'cascade' }),
    ...createUpdateTimestamps
  },
  (t) => [primaryKey({ columns: [t.assistantId, t.mcpServerId] })]
)

/**
 * Assistant-KnowledgeBase junction table
 *
 * Associates assistants with knowledge bases.
 * Both sides CASCADE: deleting either removes the association.
 *
 * `knowledgeBaseId` carries no foreign key on purpose. On an Atlas install the id names an
 * Atlas knowledge base, which never has a row in `knowledge_base`; a local FK made every
 * binding to one fail, so the binding is validated by the owning service against whichever
 * store the active brand uses. Deleting a local base cleans up its rows explicitly.
 */
export const assistantKnowledgeBaseTable = sqliteTable(
  'assistant_knowledge_base',
  {
    assistantId: text()
      .notNull()
      .references(() => assistantTable.id, { onDelete: 'cascade' }),
    knowledgeBaseId: text().notNull(),
    ...createUpdateTimestamps
  },
  (t) => [primaryKey({ columns: [t.assistantId, t.knowledgeBaseId] })]
)

/**
 * Agent-McpServer junction table
 *
 * Associates agents with MCP servers.
 * Both sides CASCADE: deleting either removes the association.
 */
export const agentMcpServerTable = sqliteTable(
  'agent_mcp_server',
  {
    agentId: text()
      .notNull()
      .references(() => agentTable.id, { onDelete: 'cascade' }),
    mcpServerId: text()
      .notNull()
      .references(() => mcpServerTable.id, { onDelete: 'cascade' }),
    ...createUpdateTimestamps
  },
  (t) => [primaryKey({ columns: [t.agentId, t.mcpServerId] })]
)

/**
 * Agent-KnowledgeBase junction table
 *
 * Associates agents with knowledge bases. Mirrors assistant_knowledge_base:
 * the binding scopes the agent's kb_* tools to these bases (empty = no kb tools).
 * The assistant side CASCADE: deleting the agent removes the association.
 *
 * `knowledgeBaseId` carries no foreign key for the same reason as the assistant table: an
 * Atlas install stores an Atlas base id here, which has no `knowledge_base` row.
 */
export const agentKnowledgeBaseTable = sqliteTable(
  'agent_knowledge_base',
  {
    agentId: text()
      .notNull()
      .references(() => agentTable.id, { onDelete: 'cascade' }),
    knowledgeBaseId: text().notNull(),
    ...createUpdateTimestamps
  },
  (t) => [primaryKey({ columns: [t.agentId, t.knowledgeBaseId] })]
)
