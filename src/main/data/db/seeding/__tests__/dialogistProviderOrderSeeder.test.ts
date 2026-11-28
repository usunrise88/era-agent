import { setupTestDatabase } from '@test-helpers/db'
import { asc, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'

import { userProviderTable } from '@data/db/schemas/userProvider'
import { DialogistProviderOrderSeeder } from '@data/db/seeding/seeders/dialogistProviderOrderSeeder'
import { generateOrderKeyBetween } from '@data/services/utils/orderKey'
import type { BrandProfile } from '@shared/utils/brand'

const brandFeatures = vi.hoisted(() => ({ dialogistAuth: true }))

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
      ...actual.getActiveBrand(),
      features: { ...actual.getActiveBrand().features, ...brandFeatures }
    })
  }
})

describe('DialogistProviderOrderSeeder', () => {
  const dbh = setupTestDatabase()

  function insertProvider(providerId: string) {
    dbh.db
      .insert(userProviderTable)
      .values({ providerId, name: providerId, orderKey: generateOrderKeyBetween(null, null) })
      .run()
  }

  function order(): string[] {
    return dbh.db
      .select({ providerId: userProviderTable.providerId })
      .from(userProviderTable)
      .orderBy(asc(userProviderTable.orderKey))
      .all()
      .map((row) => row.providerId)
  }

  it('moves the Dialogist provider above a provider created before it', () => {
    insertProvider('openai')
    insertProvider('dialogist')

    new DialogistProviderOrderSeeder().run(dbh.db)

    expect(order()[0]).toBe('dialogist')
  })

  it('leaves the order untouched when Dialogist is already first', () => {
    insertProvider('dialogist')
    insertProvider('openai')
    const before = order()

    new DialogistProviderOrderSeeder().run(dbh.db)

    expect(order()).toEqual(before)
  })

  it('does nothing when the Dialogist provider was never created', () => {
    insertProvider('openai')

    new DialogistProviderOrderSeeder().run(dbh.db)

    expect(order()).toEqual(['openai'])
  })

  it('does nothing for a brand without Dialogist auth', () => {
    brandFeatures.dialogistAuth = false
    insertProvider('openai')
    insertProvider('dialogist')

    new DialogistProviderOrderSeeder().run(dbh.db)

    expect(order()).toEqual(['openai', 'dialogist'])
    brandFeatures.dialogistAuth = true
  })

  it('keeps the column and provider identity intact when it moves the row', () => {
    insertProvider('openai')
    insertProvider('dialogist')

    new DialogistProviderOrderSeeder().run(dbh.db)

    const [row] = dbh.db.select().from(userProviderTable).where(eq(userProviderTable.providerId, 'dialogist')).all()
    expect(row?.name).toBe('dialogist')
  })
})
