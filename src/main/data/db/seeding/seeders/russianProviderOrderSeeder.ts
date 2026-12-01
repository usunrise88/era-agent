import { asc, eq } from 'drizzle-orm'

import { userProviderTable } from '@data/db/schemas/userProvider'
import { generateOrderKeySequenceBetween } from '@data/services/utils/orderKey'
import { DIALOGIST_PROVIDER_ID } from '@shared/data/presets/dialogist'
import { RUSSIAN_PROVIDER_PRESETS } from '@shared/data/presets/russianProviders'
import { getActiveBrand } from '@shared/utils/brand'

import type { DbType, ISeeder } from '../../types'

/**
 * Offer the Russian providers right after Dialogist. Preset seeding appends new providers below
 * the whole list. Runs once per install: a later manual reorder stays.
 */
export class RussianProviderOrderSeeder implements ISeeder {
  readonly name = 'russian-provider-order'
  readonly version = '1'
  readonly description = 'Move the Russian providers up the provider list'

  run(db: DbType): void {
    if (getActiveBrand().id !== 'era') return

    db.transaction((tx) => {
      const rows = tx
        .select({ providerId: userProviderTable.providerId, orderKey: userProviderTable.orderKey })
        .from(userProviderTable)
        .orderBy(asc(userProviderTable.orderKey))
        .all()
      const moved = RUSSIAN_PROVIDER_PRESETS.filter((id) => rows.some((row) => row.providerId === id))
      const kept = rows.filter((row) => !(moved as readonly string[]).includes(row.providerId))
      const dialogist = kept.findIndex((row) => row.providerId === DIALOGIST_PROVIDER_ID)
      const keys = generateOrderKeySequenceBetween(
        kept[dialogist]?.orderKey ?? null,
        kept[dialogist + 1]?.orderKey ?? null,
        moved.length
      )

      moved.forEach((providerId, index) => {
        tx.update(userProviderTable)
          .set({ orderKey: keys[index] })
          .where(eq(userProviderTable.providerId, providerId))
          .run()
      })
    })
  }
}
