import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// `app.getLocale` is real Electron surface: main-process `t()` reads it to name the provisioned Agent.
vi.mock('electron', () => ({ app: { getLocale: () => 'en-US' }, net: { fetch: vi.fn() } }))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { setupTestDatabase } from '@test-helpers/db'
import { MockApplicationUtils } from '@test-mocks/main/application'

import { application } from '@application'
import { mcpServerTable } from '@data/db/schemas/mcpServer'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { DialogistMcpServerSeeder } from '@data/db/seeding/seeders/dialogistMcpServerSeeder'
import { agentService } from '@data/services/AgentService'

import { DialogistEntityService } from '../DialogistEntityService'
import { provisionDialogistAgentTx } from '../provisionDialogistAgent'

const MODEL_ID = 'dialogist::demo-model'

describe('DialogistEntityService.listStarters', () => {
  const dbh = setupTestDatabase()
  const listTools = vi.fn()
  let phase: 'signed-in' | 'signed-out'
  let agentId: string
  let serverId: string

  beforeEach(() => {
    vi.clearAllMocks()
    phase = 'signed-in'
    listTools.mockResolvedValue([{ name: 'whoami' }, { name: 'prism_query' }, { name: 'atlas_kb_list' }])
    MockApplicationUtils.setService('McpRuntimeService', { listTools })
    MockApplicationUtils.setService('DialogistAuthService', { getState: () => ({ phase }) })

    new DialogistMcpServerSeeder().run(dbh.db)
    serverId = dbh.db.select().from(mcpServerTable).all()[0].id
    dbh.db.insert(userProviderTable).values({ providerId: 'dialogist', name: 'Dialogist', orderKey: 'a0' }).run()
    dbh.db
      .insert(userModelTable)
      .values({
        id: MODEL_ID,
        providerId: 'dialogist',
        modelId: 'demo-model',
        name: 'Demo',
        capabilities: [],
        supportsStreaming: true,
        orderKey: 'a0'
      })
      .run()
    agentId = application.get('DbService').withWriteTx((tx) => provisionDialogistAgentTx(tx, MODEL_ID)!.agent.id)
  })

  afterEach(() => {
    MockApplicationUtils.resetServices()
  })

  const answer = (id = agentId) => new DialogistEntityService().listStarters(id)
  const starters = async (id = agentId) => (await answer(id)).starters

  it('offers the renamed Dialogist Agent questions for the products the connection lists', async () => {
    agentService.updateAgent(agentId, { name: 'Помощник смены' })

    expect(await starters()).toEqual(['prism_week', 'prism_outcomes', 'prism_busiest_robots', 'atlas_bases'])
  })

  it('offers nothing to another Agent, even one with the same server', async () => {
    const other = application
      .get('DbService')
      .withWriteTx((tx) =>
        agentService.createAgentWithMcpsTx(
          tx,
          { type: 'pi-durable', name: 'Другой', instructions: '', model: MODEL_ID },
          [serverId]
        )
      )

    expect(await starters(other.id)).toEqual([])
    expect(listTools).not.toHaveBeenCalled()
  })

  it('offers nothing once the Agent no longer has the server', async () => {
    agentService.updateAgent(agentId, { mcps: [] })

    expect(await starters()).toEqual([])
    expect(listTools).not.toHaveBeenCalled()
  })

  it('does not try to connect while signed out', async () => {
    phase = 'signed-out'

    expect(await answer()).toEqual({ serverId: null, starters: [] })
    expect(listTools).not.toHaveBeenCalled()
  })

  it('leaves out a tool switched off on the server and survives a failed listing', async () => {
    dbh.db
      .update(mcpServerTable)
      .set({ disabledTools: ['prism_query'] })
      .where(eq(mcpServerTable.id, serverId))
      .run()
    expect(await starters()).toEqual(['atlas_bases'])

    // The server is still named, so that the chat can ask again once it connects.
    listTools.mockRejectedValue(new Error('offline'))
    expect(await answer()).toEqual({ serverId, starters: [] })
  })
})
