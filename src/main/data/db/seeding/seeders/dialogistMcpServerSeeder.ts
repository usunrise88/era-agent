import { and, eq } from 'drizzle-orm'

import { mcpServerTable } from '@data/db/schemas/mcpServer'
import { PRESET_MCP_SERVERS } from '@shared/data/presets/mcpServers'
import { getActiveBrand } from '@shared/utils/brand'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

import type { DbType, ISeeder } from '../../types'

/**
 * Pre-install the managed Dialogist MCP server for the Dialogist-first brand.
 *
 * The endpoint is a hosted HTTP server that authenticates through MCP OAuth, so it
 * is installed already active (no user setup) and left for the OAuth provider to
 * fetch a token on first connection. Its URL is resolved from provisioning at
 * connection time; the preset default is only the fallback before provisioning runs.
 */
export class DialogistMcpServerSeeder implements ISeeder {
  readonly name = 'dialogist-mcp-server'
  readonly version = '1'
  readonly description = 'Pre-install the managed Dialogist MCP server'

  run(db: DbType): void {
    if (!getActiveBrand().features.dialogistAuth) return

    const preset = PRESET_MCP_SERVERS.find((item) => item.name === BuiltinMcpServerNames.dialogist)
    if (!preset) return

    // Only install once: a later manual edit to the installed row stays untouched
    // until this seeder's version changes.
    const [existing] = db
      .select({ id: mcpServerTable.id })
      .from(mcpServerTable)
      .where(and(eq(mcpServerTable.name, preset.name), eq(mcpServerTable.installSource, 'builtin')))
      .limit(1)
      .all()

    if (existing) return

    db.insert(mcpServerTable)
      .values({
        name: preset.name,
        type: preset.type,
        baseUrl: preset.baseUrl,
        headers: preset.headers,
        provider: preset.provider,
        installSource: 'builtin',
        isTrusted: true,
        isActive: true,
        sortOrder: 0
      })
      .run()
  }
}
