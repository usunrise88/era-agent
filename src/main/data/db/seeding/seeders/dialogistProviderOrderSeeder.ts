import { asc, eq, ne } from 'drizzle-orm'

import { userProviderTable } from '@data/db/schemas/userProvider'
import { generateOrderKeySequenceBetween } from '@data/services/utils/orderKey'
import { loggerService } from '@logger'
import { DIALOGIST_PROVIDER_ID } from '@shared/data/presets/dialogist'
import { getActiveBrand } from '@shared/utils/brand'

import type { DbType, ISeeder } from '../../types'

const logger = loggerService.withContext('DialogistProviderOrderSeeder')

/**
 * Pin the managed Dialogist provider to the top of the provider list.
 *
 * The provider row is created by CherryAiDefaultModelSeeder through an upsert, which appends
 * it after every registry provider — for a Dialogist-first product that leaves the only
 * usable provider at the bottom of a ~40-entry list. Runs once per install: a later manual
 * reorder in the sidebar stays untouched until this seeder's version changes.
 */
export class DialogistProviderOrderSeeder implements ISeeder {
  readonly name = 'dialogist-provider-order'
  readonly version = '1'
  readonly description = 'Move the managed Dialogist provider to the top of the provider list'

  run(db: DbType): void {
    if (!getActiveBrand().features.dialogistAuth) return

    db.transaction((tx) => {
      const [dialogist] = tx
        .select({ orderKey: userProviderTable.orderKey })
        .from(userProviderTable)
        .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
        .limit(1)
        .all()

      if (!dialogist) return

      const [first] = tx
        .select({ orderKey: userProviderTable.orderKey })
        .from(userProviderTable)
        .where(ne(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
        .orderBy(asc(userProviderTable.orderKey))
        .limit(1)
        .all()

      // Nothing to move when it is already first, or when there is no other provider.
      if (!first || dialogist.orderKey < first.orderKey) return

      const [orderKey] = generateOrderKeySequenceBetween(null, first.orderKey, 1)
      tx.update(userProviderTable)
        .set({ orderKey })
        .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
        .run()

      logger.info('Moved the Dialogist provider to the top of the provider list')
    })
  }
}
