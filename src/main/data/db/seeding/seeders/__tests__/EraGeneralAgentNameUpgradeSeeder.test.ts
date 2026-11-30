import path from 'node:path'

import { setupTestDatabase } from '@test-helpers/db'
import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { agentTable } from '@data/db/schemas/agent'
import { agentSessionTable } from '@data/db/schemas/agentSession'
import { preferenceTable } from '@data/db/schemas/preference'
import { SeedRunner } from '@data/db/seeding/SeedRunner'
import { agentService } from '@data/services/AgentService'
import { agentSessionService } from '@data/services/AgentSessionService'
import { loadBuiltinAgentEnsureInput } from '@main/ai/agents/ensureBuiltinAgent'
import { AGENT_WORKSPACE_TYPE } from '@shared/data/api/schemas/agentWorkspaces'

import { CherryAssistantSeeder } from '../cherryAssistantSeeder'
import { CherrySupportSeeder } from '../cherrySupportSeeder'
import { EraGeneralAgentNameUpgradeSeeder } from '../EraGeneralAgentNameUpgradeSeeder'

describe('EraGeneralAgentNameUpgradeSeeder', () => {
  const dbh = setupTestDatabase()

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const run = () => new SeedRunner(dbh.db).runAll([new EraGeneralAgentNameUpgradeSeeder()])
  const row = (id: string) => dbh.db.select().from(agentTable).where(eq(agentTable.id, id)).get()!
  const names = () =>
    dbh.db
      .select()
      .from(agentTable)
      .all()
      .map((agent) => agent.name)

  /** A built-in assistant as an earlier release left it. */
  function insertAgent(name: string, overrides: Partial<typeof agentTable.$inferInsert> = {}) {
    const id = overrides.id ?? 'builtin-assistant'
    dbh.db
      .insert(agentTable)
      .values({
        id,
        type: 'pi-durable',
        name,
        instructions: 'Kept instructions',
        configuration: { builtin_role: 'assistant' },
        orderKey: 'a0',
        ...overrides
      })
      .run()
    return id
  }

  it.each(['Era Agent', 'Era Assistant', 'Era Ассистент', 'Cherry Assistant', 'Cherry 小助手'])(
    'renames an installed built-in still called %s and changes nothing else about it',
    (stockName) => {
      const id = insertAgent(stockName)
      dbh.db.transaction((tx) => {
        agentSessionService.createTx(tx, 'history', {
          agentId: id,
          name: 'Old chat',
          workspace: { type: AGENT_WORKSPACE_TYPE.SYSTEM }
        })
      })
      const before = row(id)

      run()

      const after = row(id)
      expect(after.name).toBe('Общий агент')
      expect({ ...after, name: stockName, updatedAt: before.updatedAt }).toEqual(before)
      expect(dbh.db.select().from(agentSessionTable).where(eq(agentSessionTable.agentId, id)).all()).toMatchObject([
        { id: 'history', name: 'Old chat' }
      ])
    }
  )

  it('uses the language the user picked', () => {
    dbh.db.insert(preferenceTable).values({ scope: 'default', key: 'app.language', value: 'en-US' }).run()
    const id = insertAgent('Era Agent')

    run()

    expect(row(id).name).toBe('General Agent')
  })

  it('leaves a renamed built-in, Era Support and user agents alone', () => {
    insertAgent('Мой помощник')
    insertAgent('Era Support', { id: 'support', configuration: { builtin_role: 'support' }, orderKey: 'a1' })
    insertAgent('Era Agent', { id: 'own', configuration: {}, orderKey: 'a2' })

    run()

    expect(names()).toEqual(['Мой помощник', 'Era Support', 'Era Agent'])
  })

  it('does not rename again once the user takes an old name back', () => {
    const id = insertAgent('Era Agent')
    run()
    dbh.db.update(agentTable).set({ name: 'Era Agent' }).where(eq(agentTable.id, id)).run()

    run()

    expect(row(id).name).toBe('Era Agent')
  })

  it('renames a trashed built-in without restoring it, and creates none after a purge', () => {
    const id = insertAgent('Era Agent', { deletedAt: 1 })

    run()
    expect(row(id)).toMatchObject({ name: 'Общий агент', deletedAt: 1 })

    dbh.db.delete(agentTable).run()
    new EraGeneralAgentNameUpgradeSeeder().run(dbh.db)
    expect(names()).toEqual([])
  })

  it('seeds a fresh library under the new name, with Era Support unchanged', () => {
    new SeedRunner(dbh.db).runAll([
      new CherryAssistantSeeder(),
      new EraGeneralAgentNameUpgradeSeeder(),
      new CherrySupportSeeder()
    ])

    expect(names().sort()).toEqual(['Era Support', 'Общий агент'])
  })

  it('gives a built-in recreated at runtime the new name in the app language', () => {
    vi.spyOn(application, 'getPath').mockImplementation((key, filename) =>
      key === 'feature.agents.builtin'
        ? path.resolve('resources/builtin-agents')
        : path.resolve('/mock', key, filename ?? '')
    )
    MockMainPreferenceServiceUtils.setPreferenceValue('app.language', 'en-US')

    expect(agentService.ensureBuiltinAgent(loadBuiltinAgentEnsureInput('assistant')).name).toBe('General Agent')
    expect(agentService.ensureBuiltinAgent(loadBuiltinAgentEnsureInput('support')).name).toBe('Era Support')
  })

  it('leaves the Cherry build alone', () => {
    vi.stubGlobal('__APP_BRAND__', 'cherry')
    insertAgent('Cherry Assistant')

    run()

    expect(names()).toEqual(['Cherry Assistant'])
  })
})
