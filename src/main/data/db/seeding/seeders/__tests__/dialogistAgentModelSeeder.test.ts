import { setupTestDatabase } from '@test-helpers/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { agentTable } from '@data/db/schemas/agent'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { DIALOGIST_DEFAULT_UNIQUE_MODEL_ID, DIALOGIST_PROVIDER_ID } from '@shared/data/presets/dialogist'
import { ENDPOINT_TYPE } from '@shared/data/types/model'

import { DialogistAgentModelSeeder } from '../dialogistAgentModelSeeder'

function insertDialogistProvider(db: ReturnType<typeof setupTestDatabase>['db']) {
  db.insert(userProviderTable)
    .values({
      providerId: DIALOGIST_PROVIDER_ID,
      presetProviderId: DIALOGIST_PROVIDER_ID,
      name: 'Dialogist',
      endpointConfigs: { [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: { baseUrl: 'https://gw.dialogist.cc/v1' } },
      defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
      apiKeys: [],
      isEnabled: true,
      orderKey: 'a0'
    })
    .run()
}

function insertStaleModel(db: ReturnType<typeof setupTestDatabase>['db'], id = 'dialogist::qwen-3.8-27b') {
  db.insert(userModelTable)
    .values({
      id,
      providerId: DIALOGIST_PROVIDER_ID,
      modelId: 'qwen-3.8-27b',
      name: 'Qwen 3.8 27B',
      capabilities: [],
      supportsStreaming: true,
      isEnabled: true,
      isHidden: false,
      orderKey: 'a0'
    })
    .run()
}

describe('DialogistAgentModelSeeder', () => {
  const dbh = setupTestDatabase()

  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    dbh.db.delete(agentTable).run()
    dbh.db.delete(userModelTable).run()
    dbh.db.delete(userProviderTable).run()
  })

  it('moves an installed Agent off the retired model id and hides that row', () => {
    insertDialogistProvider(dbh.db)
    insertStaleModel(dbh.db)
    dbh.db
      .insert(agentTable)
      .values([
        {
          id: 'assistant',
          type: 'pi-durable',
          name: 'Era Assistant',
          instructions: '',
          model: 'dialogist::qwen-3.8-27b',
          orderKey: 'a0'
        },
        {
          id: 'support',
          type: 'pi-durable',
          name: 'Era Support',
          instructions: '',
          model: 'dialogist::qwen-3.8-27b',
          planModel: 'dialogist::qwen-3.8-27b',
          smallModel: 'dialogist::qwen-3.8-27b',
          orderKey: 'a1'
        }
      ])
      .run()

    new DialogistAgentModelSeeder().run(dbh.db)

    const agents = dbh.db.select().from(agentTable).all()
    expect(agents.find((row) => row.id === 'assistant')?.model).toBe(DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)
    const support = agents.find((row) => row.id === 'support')
    expect(support?.model).toBe(DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)
    expect(support?.planModel).toBe(DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)
    expect(support?.smallModel).toBe(DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)

    // The destination row is what the composer resolves; the retired row stays only for history.
    const current = dbh.db
      .select()
      .from(userModelTable)
      .where(eq(userModelTable.id, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID))
      .get()
    expect(current).toMatchObject({ name: 'Qwen 4 35B A3B', isEnabled: true, isHidden: false })
    const stale = dbh.db.select().from(userModelTable).where(eq(userModelTable.id, 'dialogist::qwen-3.8-27b')).get()
    expect(stale?.isHidden).toBe(true)
  })

  it('leaves an Agent on the model the user chose', () => {
    insertDialogistProvider(dbh.db)
    insertStaleModel(dbh.db)
    dbh.db
      .insert(userProviderTable)
      .values({
        providerId: 'openai',
        presetProviderId: 'openai',
        name: 'OpenAI',
        defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
        apiKeys: [],
        isEnabled: true,
        orderKey: 'a1'
      })
      .run()
    dbh.db
      .insert(userModelTable)
      .values({
        id: 'openai::gpt-4o',
        providerId: 'openai',
        modelId: 'gpt-4o',
        name: 'GPT-4o',
        capabilities: [],
        supportsStreaming: true,
        isEnabled: true,
        isHidden: false,
        orderKey: 'a1'
      })
      .run()
    dbh.db
      .insert(agentTable)
      .values({
        id: 'own',
        type: 'pi-durable',
        name: 'Mine',
        instructions: '',
        model: 'openai::gpt-4o',
        orderKey: 'a0'
      })
      .run()

    new DialogistAgentModelSeeder().run(dbh.db)

    expect(dbh.db.select().from(agentTable).get()?.model).toBe('openai::gpt-4o')
    // No Agent needs the fallback row, so a gateway-less install does not gain one.
    expect(
      dbh.db.select().from(userModelTable).where(eq(userModelTable.id, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)).get()
    ).toBeUndefined()
  })

  it('does nothing when the Agent library is empty', () => {
    insertDialogistProvider(dbh.db)
    insertStaleModel(dbh.db)

    new DialogistAgentModelSeeder().run(dbh.db)

    expect(
      dbh.db.select().from(userModelTable).where(eq(userModelTable.id, DIALOGIST_DEFAULT_UNIQUE_MODEL_ID)).get()
    ).toBeUndefined()
  })
})
