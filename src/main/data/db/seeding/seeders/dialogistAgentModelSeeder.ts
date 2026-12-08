import { and, eq, ne } from 'drizzle-orm'

import { agentTable } from '@data/db/schemas/agent'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { agentService } from '@data/services/AgentService'
import { insertManyWithOrderKey } from '@data/services/utils/orderKey'
import { loggerService } from '@logger'
import {
  DIALOGIST_DEFAULT_MODEL_ID,
  DIALOGIST_DEFAULT_UNIQUE_MODEL_ID,
  DIALOGIST_PROVIDER_ID
} from '@shared/data/presets/dialogist'
import { getActiveBrand } from '@shared/utils/brand'

import type { DbType, ISeeder } from '../../types'
import { createDialogistModelRow } from './cherryaiDefaultModelSeeder'

const logger = loggerService.withContext('DialogistAgentModelSeeder')

/**
 * Repoint installed Agents left on a retired Dialogist model id.
 *
 * 0.3.2 renamed the gateway's default from `qwen-3.8-27b` to `qwen3.6`, and the seeded
 * builtin Agents kept the old row id, so chat reported "select a model" for an Agent that
 * already had one. Provisioning migrates these rows on every sync; this seeder covers the
 * window before the gateway answers, and installs that never sign in again.
 */
export class DialogistAgentModelSeeder implements ISeeder {
  readonly name = 'dialogist-agent-model'
  readonly version = '1'
  readonly description = 'Move Agents off a retired Dialogist model onto the current default'

  run(db: DbType): void {
    if (!getActiveBrand().features.dialogistAuth) return

    db.transaction((tx) => {
      const [provider] = tx
        .select({ providerId: userProviderTable.providerId })
        .from(userProviderTable)
        .where(eq(userProviderTable.providerId, DIALOGIST_PROVIDER_ID))
        .limit(1)
        .all()
      if (!provider) return

      // Every Dialogist row but the fallback default is one the gateway no longer serves.
      const retired = and(
        eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID),
        ne(userModelTable.modelId, DIALOGIST_DEFAULT_MODEL_ID)
      )
      const retiredIds = tx
        .select({ id: userModelTable.id })
        .from(userModelTable)
        .where(retired)
        .all()
        .map((row) => row.id)
      if (retiredIds.length === 0) return

      const retiredSet = new Set(retiredIds)
      const needsRepointing = tx
        .select({ model: agentTable.model, planModel: agentTable.planModel, smallModel: agentTable.smallModel })
        .from(agentTable)
        .all()
        .some((agent) => [agent.model, agent.planModel, agent.smallModel].some((id) => id && retiredSet.has(id)))
      // Only create the destination row when an Agent needs it: a gateway-less install must
      // not gain a model it cannot use.
      if (!needsRepointing) return

      const [existingDefault] = tx
        .select({ id: userModelTable.id })
        .from(userModelTable)
        .where(eq(userModelTable.id, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID))
        .limit(1)
        .all()
      if (!existingDefault) {
        insertManyWithOrderKey(tx, userModelTable, [createDialogistModelRow(DIALOGIST_DEFAULT_MODEL_ID)], {
          pkColumn: userModelTable.id,
          scope: eq(userModelTable.providerId, DIALOGIST_PROVIDER_ID)
        })
      }

      // A retired row stays for message history but must not be offered again.
      tx.update(userModelTable).set({ isHidden: true }).where(retired).run()

      const changed = agentService.repointAgentModelsTx(tx, retiredIds, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)
      if (changed.length > 0) {
        logger.info('Moved Agents off a retired Dialogist model', {
          providerId: DIALOGIST_PROVIDER_ID,
          from: retiredIds,
          to: DIALOGIST_DEFAULT_UNIQUE_MODEL_ID,
          agentCount: changed.length
        })
      }
    })
  }
}
