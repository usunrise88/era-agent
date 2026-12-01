import { insertAgentSessionMessages, setupTestDatabase } from '@test-helpers/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { agentSessionTable } from '@data/db/schemas/agentSession'
import { agentSessionMessageTable } from '@data/db/schemas/agentSessionMessage'
import { agentWorkspaceTable } from '@data/db/schemas/agentWorkspace'
import { mcpServerTable } from '@data/db/schemas/mcpServer'
import { noteTable } from '@data/db/schemas/note'
import { preferenceTable } from '@data/db/schemas/preference'

import { rewriteDatabasePaths } from '../profileDatabases'

const OLD = '/home/nobody/.config/CherryStudio'
const NEW = '/home/nobody/.config/EraAgent'
const MOVES = [
  { from: OLD, to: NEW },
  { from: '/home/nobody/.cherrystudio', to: '/home/nobody/.era-agent' }
]
const SYSTEM_WORKSPACE = `${OLD}/Data/Agents/system/2026-01-02/11111111-1111-4111-8111-111111111111`

describe('rewriteDatabasePaths', () => {
  const dbh = setupTestDatabase()

  const addWorkspace = (id: string, path: string, type: 'user' | 'system') =>
    dbh.db.insert(agentWorkspaceTable).values({ id, name: id, path, type, orderKey: id }).run()

  const addSession = (id: string, workspaceId: string) =>
    dbh.db.insert(agentSessionTable).values({ id, name: id, workspaceId, orderKey: id }).run()

  const addMessage = (id: string, sessionId: string) =>
    insertAgentSessionMessages(dbh.db, {
      id,
      sessionId,
      role: 'assistant',
      status: 'success',
      data: {
        parts: [
          { type: 'file', mediaType: 'image/png', url: `file://${OLD}/Data/Files/picture.png` },
          { type: 'text', text: `The folder ${OLD}/Data is mentioned here` }
        ],
        runtimeAnchor: { checkpoint: { runtime: 'claude-code', configDir: `${OLD}/Data/Agents/.claude` } }
      }
    })

  const data = (id: string) =>
    dbh.db.select().from(agentSessionMessageTable).where(eq(agentSessionMessageTable.id, id)).get()!.data as {
      runtimeAnchor: { checkpoint: { configDir: string } }
    }

  it('points stored paths at the new folders and leaves everything else alone', () => {
    addWorkspace('inside', `${OLD}/Data/projects/site`, 'user')
    addWorkspace('outside', '/home/nobody/projects/site', 'user')
    addWorkspace('sibling', `${OLD}Dev/Data/projects/site`, 'user')
    dbh.db
      .insert(preferenceTable)
      .values({ key: 'feature.notes.path', value: `${OLD}/Data/Notes` })
      .run()
    dbh.db
      .insert(noteTable)
      .values({ rootPath: `${OLD}/Data/Notes`, path: `${OLD}/Data/Notes/plan.md`, isStarred: true })
      .run()
    dbh.db
      .insert(mcpServerTable)
      .values({
        name: 'invented',
        dxtPath: '/home/nobody/.cherrystudio/mcp/invented',
        args: ['--root', `${OLD}/Data/Workspace`]
      })
      .run()

    rewriteDatabasePaths(dbh.sqlite.name, MOVES)

    const workspaces = Object.fromEntries(
      dbh.db
        .select()
        .from(agentWorkspaceTable)
        .all()
        .map((row) => [row.id, row.path])
    )
    expect(workspaces).toEqual({
      inside: `${NEW}/Data/projects/site`,
      outside: '/home/nobody/projects/site',
      sibling: `${OLD}Dev/Data/projects/site`
    })
    expect(dbh.db.select().from(preferenceTable).get()!.value).toBe(`${NEW}/Data/Notes`)
    expect(dbh.db.select().from(noteTable).get()).toMatchObject({
      rootPath: `${NEW}/Data/Notes`,
      path: `${NEW}/Data/Notes/plan.md`
    })
    expect(dbh.db.select().from(mcpServerTable).get()).toMatchObject({
      dxtPath: '/home/nobody/.era-agent/mcp/invented',
      args: ['--root', `${NEW}/Data/Workspace`]
    })
  })

  it('leaves managed workspaces and their checkpoints to the startup repair', () => {
    addWorkspace('managed', SYSTEM_WORKSPACE, 'system')
    addWorkspace('chosen', '/home/nobody/projects/site', 'user')
    addSession('s-managed', 'managed')
    addSession('s-chosen', 'chosen')
    addMessage('m-managed', 's-managed')
    addMessage('m-chosen', 's-chosen')

    rewriteDatabasePaths(dbh.sqlite.name, MOVES)

    expect(dbh.db.select().from(agentWorkspaceTable).where(eq(agentWorkspaceTable.id, 'managed')).get()!.path).toBe(
      SYSTEM_WORKSPACE
    )
    expect(data('m-managed').runtimeAnchor.checkpoint.configDir).toBe(`${OLD}/Data/Agents/.claude`)
    expect(data('m-chosen').runtimeAnchor.checkpoint.configDir).toBe(`${NEW}/Data/Agents/.claude`)

    // Attachments move either way; text that only mentions the folder stays as written.
    const parts = dbh.sqlite.prepare('SELECT * FROM agent_session_message_part').all()
    expect(JSON.stringify(parts)).toContain(`file://${NEW}/Data/Files/picture.png`)
    expect(JSON.stringify(parts)).not.toContain(`file://${OLD}/Data/Files`)
    expect(JSON.stringify(parts)).toContain(`The folder ${OLD}/Data is mentioned here`)
  })
})
