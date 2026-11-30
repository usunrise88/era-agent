import { and, eq, inArray, sql } from 'drizzle-orm'

import { agentTable } from '@data/db/schemas/agent'
import { preferenceTable } from '@data/db/schemas/preference'
import { brandBuiltinAgentName } from '@data/services/builtinAgentDefaults'
import { BUILTIN_AGENT_ROLE } from '@shared/ai/builtinAgent'
import { resolveStartupLanguage } from '@shared/utils/languages'

import type { DbType, ISeeder } from '../../types'

// Every name an Era release gave the untouched built-in, whether seeded or restored from its package.
const STOCK_NAMES = ['Era Agent', 'Era Assistant', 'Era Ассистент', 'Cherry Assistant', 'Cherry 小助手']

export class EraGeneralAgentNameUpgradeSeeder implements ISeeder {
  readonly name = 'eraGeneralAgentNameUpgrade'
  readonly version = '1'
  readonly description = 'Rename the stock built-in Era Agent to the General Agent'
  readonly executionPolicy = 'run-on-change' as const

  run(db: DbType): void {
    const [language] = db
      .select({ value: preferenceTable.value })
      .from(preferenceTable)
      .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, 'app.language')))
      .limit(1)
      .all()
    const name = brandBuiltinAgentName(
      BUILTIN_AGENT_ROLE.ASSISTANT,
      resolveStartupLanguage(language?.value as string | null | undefined, null)
    )
    if (!name) return

    // A trashed row is renamed too, without leaving the trash, so a later restore shows the same name.
    db.update(agentTable)
      .set({ name })
      .where(
        and(
          sql`json_extract(${agentTable.configuration}, '$.builtin_role') = ${BUILTIN_AGENT_ROLE.ASSISTANT}`,
          inArray(agentTable.name, STOCK_NAMES)
        )
      )
      .run()
  }
}
