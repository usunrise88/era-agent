import * as z from 'zod'

import type { CherryMessagePart } from '@shared/data/types/message'
import { readCherryMeta } from '@shared/data/types/uiParts'

import { num, record, records, text } from './read'

/** What a person can mention as `@type:name`: entities, whichever product holds them. */
export const DIALOGIST_MENTION_TYPES = ['knowledge_base', 'robot', 'agent', 'instrument'] as const
export type DialogistMentionType = (typeof DIALOGIST_MENTION_TYPES)[number]

export const dialogistEntitySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  code: z.string().optional(),
  description: z.string().optional(),
  state: z.enum(['disabled', 'draft']).optional(),
  agentKind: z.string().optional(),
  version: z.number().optional(),
  chunks: z.number().optional(),
  createdAt: z.string().optional()
})
export type DialogistEntity = z.infer<typeof dialogistEntitySchema>

export const dialogistEntityListSchema = z.strictObject({
  /** `unavailable`: the managed server is off; `unauthorized`: it is not signed in; `error`: no answer. */
  status: z.enum(['ok', 'unavailable', 'unauthorized', 'forbidden', 'error']),
  entities: z.array(dialogistEntitySchema)
})
export type DialogistEntityList = z.infer<typeof dialogistEntityListSchema>

/** Ids end up inside the text the model reads, so nothing but a plain id is accepted. */
const ENTITY_ID = /^[A-Za-z0-9_-]{1,128}$/
const TOKEN_ID = new RegExp(`^dialogist:(${DIALOGIST_MENTION_TYPES.join('|')}):([A-Za-z0-9_-]{1,128})$`)
const TYPED_QUERY = new RegExp(`^(${DIALOGIST_MENTION_TYPES.join('|')}):(.*)$`, 'i')

const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim()

export function dialogistMentionLabel(type: DialogistMentionType, name: string): string {
  return `@${type}:${oneLine(name)}`
}

/** The chip's id is where the mentioned object's id travels: drafts, queue and history all keep it. */
export function dialogistMentionTokenId(type: DialogistMentionType, entityId: string): string {
  return `dialogist:${type}:${entityId}`
}

export function parseDialogistMentionTokenId(tokenId: string): { type: DialogistMentionType; id: string } | null {
  const match = TOKEN_ID.exec(tokenId)
  return match ? { type: match[1] as DialogistMentionType, id: match[2] } : null
}

/** An `@` query that already names a type (`robot:Тест`), without the `@`. */
export function parseDialogistMentionQuery(query: string): { type: DialogistMentionType; name: string } | null {
  const match = TYPED_QUERY.exec(query)
  return match ? { type: match[1].toLowerCase() as DialogistMentionType, name: match[2] } : null
}

const LIST_KEYS: Record<DialogistMentionType, readonly string[]> = {
  knowledge_base: ['result', 'items', 'bases'],
  robot: ['robots'],
  agent: ['agents'],
  instrument: ['tools']
}

const STATES: Record<DialogistMentionType, (entry: Record<string, unknown>) => DialogistEntity['state']> = {
  knowledge_base: (entry) => (entry.active === false ? 'disabled' : undefined),
  robot: (entry) => (entry.enabled === false ? 'disabled' : undefined),
  agent: (entry) => (entry.active_version === null ? 'draft' : undefined),
  instrument: (entry) => (entry.versions === 0 ? 'draft' : undefined)
}

function readEntity(type: DialogistMentionType, entry: Record<string, unknown>): DialogistEntity | undefined {
  const name = text(entry.name)
  if (typeof entry.id !== 'string' || !ENTITY_ID.test(entry.id) || !name || entry.archived === true) return undefined

  const optional = {
    code: type === 'robot' || type === 'instrument' ? text(entry.code, 60) : undefined,
    description: text(entry.description, 200),
    state: STATES[type](entry),
    agentKind: type === 'agent' ? text(entry.kind, 40) : undefined,
    version: type === 'agent' ? num(entry.active_version) : undefined,
    chunks: type === 'knowledge_base' ? num(entry.chunk_count) : undefined,
    createdAt: typeof entry.created_at === 'string' ? entry.created_at : undefined
  }
  return {
    id: entry.id,
    name: oneLine(name),
    ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined))
  }
}

/** Reads a product's list answer; `undefined` when it is not a list at all. */
export function readDialogistEntities(type: DialogistMentionType, payload: unknown): DialogistEntity[] | undefined {
  const body = record(payload)
  // Atlas answers this instead of a list when the organization has no knowledge bases connected.
  if (body?.connected === false) return []
  const list = Array.isArray(payload) ? payload : LIST_KEYS[type].map((key) => body?.[key]).find(Array.isArray)
  return records(list)
    ?.flatMap((entry) => readEntity(type, entry) ?? [])
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
}

/** One line per object, with the call spelled out: the model must not have to guess a tool or a parameter. */
const MODEL_HINTS: Record<DialogistMentionType, (id: string) => string> = {
  knowledge_base: (id) =>
    `a knowledge base. Search it with atlas_search(knowledge_bases=["${id}"], query=...); details: atlas_kb_get(kb="${id}").`,
  robot: (id) =>
    `a robot. Read it with forge_robot_get(robot="${id}"); its calls: secondchain_sessions_list(robot="${id}").`,
  agent: (id) => `a Forge dialog agent (not you). Read it with forge_agent_get(agent="${id}").`,
  instrument: (id) => `a Forge instrument that dialog agents call. Read it with forge_tool_get(tool="${id}").`
}

/**
 * What the model is told about the objects mentioned in a message: type, name, id and the Dialogist
 * tool to use. Empty when there is none. A mention whose text was edited away is not described.
 */
export function describeDialogistMentions(parts: readonly CherryMessagePart[]): string {
  const lines = new Map<string, string>()
  for (const part of parts) {
    if (part.type !== 'text') continue
    for (const token of readCherryMeta(part)?.composer?.tokens ?? []) {
      const mention = parseDialogistMentionTokenId(token.id)
      if (!mention || !part.text.includes(token.label)) continue
      lines.set(token.id, `- ${JSON.stringify(token.label)} is ${MODEL_HINTS[mention.type](mention.id)}`)
    }
  }
  if (!lines.size) return ''
  return [
    // Runtimes defer MCP tools and prefix their names, so a tool may have to be searched for first.
    'The @-mentions above are Dialogist objects. Use these ids with the Dialogist tools and never show an id to the user. If a tool below is not in your tool list, search your tools for its name.',
    ...lines.values()
  ].join('\n')
}
