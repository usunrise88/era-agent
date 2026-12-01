// Checks and path rewriting for the copied databases. Never opened on the source.

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import Database from 'better-sqlite3'

import { registerKnowledgeFunctions } from '@data/db/knowledgeFunctions'
import { isMac, isWin } from '@main/core/platform'

export interface PathMove {
  from: string
  to: string
}

const SQLITE_HEADER = 'SQLite format 3\u0000'

const foldCase = (value: string) => (isWin || isMac ? value.toLowerCase() : value)

/** The spellings a stored path takes: native, forward slashes, and file URLs. */
function spellings({ from, to }: PathMove): Array<[string, string]> {
  const posix = (value: string) => value.replaceAll('\\', '/')
  return [
    [from, to],
    [posix(from), posix(to)],
    [`file://${from}`, `file://${to}`],
    [pathToFileURL(from).href, pathToFileURL(to).href]
  ]
}

/** Rewrites a value that is a path under a moved folder; text merely mentioning one stays. */
export function rewritePath(value: string, moves: readonly PathMove[]): string {
  if (value.includes('\n')) return value
  for (const move of moves) {
    for (const [from, to] of spellings(move)) {
      if (!foldCase(value).startsWith(foldCase(from))) continue
      const rest = value.slice(from.length)
      if (rest === '' || '/\\?#'.includes(rest[0])) return to + rest
    }
  }
  return value
}

function rewriteJson(value: unknown, moves: readonly PathMove[]): unknown {
  if (typeof value === 'string') return rewritePath(value, moves)
  if (Array.isArray(value)) return value.map((item) => rewriteJson(item, moves))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewriteJson(item, moves)]))
  }
  return value
}

function parseJson(value: string): unknown {
  if (!/^[[{"]/.test(value)) return undefined
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

/**
 * Rewrites one stored column value. `keepCheckpoint` leaves `runtimeAnchor.checkpoint` alone:
 * the startup repair of managed agent workspaces recognizes its history by the old folder.
 */
function rewriteColumn(value: string, moves: readonly PathMove[], keepCheckpoint = false): string {
  const parsed = parseJson(value)
  if (parsed === undefined) return rewritePath(value, moves)
  const next = rewriteJson(parsed, moves) as { runtimeAnchor?: { checkpoint?: unknown } }
  if (keepCheckpoint) {
    const checkpoint = (parsed as { runtimeAnchor?: { checkpoint?: unknown } }).runtimeAnchor?.checkpoint
    if (checkpoint !== undefined && next.runtimeAnchor) next.runtimeAnchor.checkpoint = checkpoint
  }
  const serialized = JSON.stringify(next)
  return serialized === JSON.stringify(parsed) ? value : serialized
}

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`

/**
 * Points every stored path at the new folders. Managed agent workspaces (and their checkpoints)
 * keep the old paths on purpose: relocateSystemWorkspaces moves them with their native history.
 * @returns the number of rewritten rows
 */
export function rewriteDatabasePaths(databaseFile: string, moves: readonly PathMove[]): number {
  const db = new Database(databaseFile, { fileMustExist: true })
  try {
    registerKnowledgeFunctions(db)
    const needles = moves.map((move) => path.basename(move.from).toLowerCase())
    const mentions = (column: string) => needles.map(() => `instr(lower(${column}), ?) > 0`).join(' OR ')
    const tables = (db.pragma('table_list') as Array<{ schema: string; name: string; type: string }>).filter(
      (table) => table.schema === 'main' && table.type === 'table' && !table.name.startsWith('sqlite_')
    )
    let changed = 0

    const rewrite = db.transaction(() => {
      for (const { name: table } of tables) {
        const columns = (db.pragma(`table_xinfo(${quote(table)})`) as Array<{ name: string; hidden: number }>).filter(
          (column) => column.hidden === 0
        )
        for (const { name: column } of columns) {
          if (table === 'agent_session_message' && column === 'data') continue
          const keep = table === 'agent_workspace' && column === 'path' ? ` AND "type" <> 'system'` : ''
          const values = db
            .prepare(
              `SELECT DISTINCT ${quote(column)} FROM ${quote(table)}
               WHERE typeof(${quote(column)}) = 'text' AND (${mentions(quote(column))})${keep}`
            )
            .pluck()
            .all(...needles) as string[]
          const update = db.prepare(`UPDATE ${quote(table)} SET ${quote(column)} = ? WHERE ${quote(column)} = ?${keep}`)
          for (const value of values) {
            const next = rewriteColumn(value, moves)
            if (next !== value) changed += update.run(next, value).changes
          }
        }
      }

      if (!tables.some((table) => table.name === 'agent_session_message')) return
      const messages = db
        .prepare(
          `SELECT m.id AS id, m.data AS data, w.type AS workspaceType FROM agent_session_message m
           JOIN agent_session s ON s.id = m.session_id
           JOIN agent_workspace w ON w.id = s.workspace_id
           WHERE ${mentions('m.data')}`
        )
        .all(...needles) as Array<{ id: string; data: string; workspaceType: string }>
      const update = db.prepare('UPDATE agent_session_message SET data = ? WHERE id = ?')
      for (const message of messages) {
        const next = rewriteColumn(message.data, moves, message.workspaceType === 'system')
        if (next !== message.data) changed += update.run(next, message.id).changes
      }
    })
    rewrite()
    return changed
  } finally {
    db.close()
  }
}

function isSqliteFile(file: string): boolean {
  const header = Buffer.alloc(SQLITE_HEADER.length)
  const handle = fs.openSync(file, 'r')
  try {
    fs.readSync(handle, header, 0, header.length, 0)
  } finally {
    fs.closeSync(handle)
  }
  return header.toString('latin1') === SQLITE_HEADER
}

/** Runs SQLite's integrity check on each listed file that is a database. */
export function assertDatabasesIntact(files: readonly string[]): void {
  for (const file of files) {
    if (!/\.(sqlite|db)$/.test(file) || !isSqliteFile(file)) continue
    const db = new Database(file, { fileMustExist: true })
    try {
      registerKnowledgeFunctions(db)
      const result = db.pragma('integrity_check', { simple: true })
      if (result !== 'ok') throw new Error(`database is damaged: ${file}: ${String(result)}`)
    } finally {
      db.close()
    }
  }
}
