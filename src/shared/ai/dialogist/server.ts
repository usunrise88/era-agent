import type { McpServer } from '@shared/data/types/mcpServer'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

/** Where a tool part carries the card built for it: UI metadata, which the model never reads. */
export const DIALOGIST_CARD_KEY = 'dialogistCard'

/** The Dialogist MCP server the app installs itself. A server a person added never matches. */
export const isManagedDialogistServer = (server: Pick<McpServer, 'name' | 'installSource'>): boolean =>
  server.installSource === 'builtin' && server.name === BuiltinMcpServerNames.dialogist
