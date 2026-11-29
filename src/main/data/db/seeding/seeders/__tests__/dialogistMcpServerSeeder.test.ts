import { setupTestDatabase } from '@test-helpers/db'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { mcpServerTable } from '@data/db/schemas/mcpServer'
import { DialogistMcpServerSeeder } from '@data/db/seeding/seeders/dialogistMcpServerSeeder'
import type { BrandProfile } from '@shared/utils/brand'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

const brandMocks = vi.hoisted(() => ({ dialogistAuth: true }))

// Only the surface the seeder touches; a value import would drag the module in just for a type.
type BrandModuleShape = {
  BRAND_PROFILES: Record<string, BrandProfile>
  getActiveBrandId: () => string
  getActiveBrand: () => BrandProfile
}

vi.mock('@shared/utils/brand', async (importOriginal) => {
  const actual = await importOriginal<BrandModuleShape>()
  return {
    ...actual,
    getActiveBrand: () => ({
      ...actual.BRAND_PROFILES[actual.getActiveBrandId()],
      features: {
        ...actual.BRAND_PROFILES[actual.getActiveBrandId()].features,
        dialogistAuth: brandMocks.dialogistAuth
      }
    })
  }
})

describe('DialogistMcpServerSeeder', () => {
  const dbh = setupTestDatabase()

  beforeEach(() => {
    brandMocks.dialogistAuth = true
  })

  const rowsFor = () =>
    dbh.db.select().from(mcpServerTable).where(eq(mcpServerTable.name, BuiltinMcpServerNames.dialogist)).all()

  it('pre-installs the Dialogist MCP server active for the Dialogist brand', () => {
    new DialogistMcpServerSeeder().run(dbh.db)

    const [row] = rowsFor()
    expect(row).toMatchObject({
      name: BuiltinMcpServerNames.dialogist,
      type: 'streamableHttp',
      baseUrl: 'https://mcp.dialogist.cc/mcp',
      installSource: 'builtin',
      isTrusted: true,
      isActive: true
    })
  })

  it('is idempotent and leaves an already-installed row untouched', () => {
    new DialogistMcpServerSeeder().run(dbh.db)
    new DialogistMcpServerSeeder().run(dbh.db)

    expect(rowsFor()).toHaveLength(1)
  })

  it('does nothing for a brand without Dialogist auth', () => {
    brandMocks.dialogistAuth = false

    new DialogistMcpServerSeeder().run(dbh.db)

    expect(rowsFor()).toEqual([])
  })
})
