import * as z from 'zod'

import { AGENT_RUNTIME_CAPABILITIES } from '@shared/ai/agentRuntimeCapabilities'
import type { AgentPermissionMode } from '@shared/data/api/schemas/agents'
import type { AgentType } from '@shared/data/types/agent'
import { getActiveBrand } from '@shared/utils/brand'
import { toAvatarEmoji } from '@shared/utils/emoji'

export type AutoConfigKind = 'assistant' | 'agent'

export type AutoConfigCatalogItem = { id: string; name: string; description?: string | null }

export type AutoConfigCatalogs = {
  /** Installed non-builtin skills; builtins are always enabled for new agents. */
  skills: AutoConfigCatalogItem[]
  knowledgeBases: AutoConfigCatalogItem[]
  /** Installed servers, plus uninstalled configuration-free featured servers under {@link toFeaturedMcpId}. */
  mcpServers: AutoConfigCatalogItem[]
}

const FEATURED_MCP_ID_PREFIX = 'preset:'

/** Stable ID for a featured marketplace MCP server that is not installed yet. */
export const toFeaturedMcpId = (presetName: string) => `${FEATURED_MCP_ID_PREFIX}${presetName}`

/** The preset name behind a {@link toFeaturedMcpId} ID, or `undefined` for an installed server's ID. */
export const getFeaturedMcpName = (id: string) =>
  id.startsWith(FEATURED_MCP_ID_PREFIX) ? id.slice(FEATURED_MCP_ID_PREFIX.length) : undefined

/** A validated configuration that only references resources present in the supplied catalogs. */
export type AutoConfigDraft = {
  name: string
  /** `undefined` when the model's choice was not a single non-flag emoji. */
  emoji?: string
  description: string
  prompt: string
  knowledgeBaseIds: string[]
  mcpServerIds: string[]
  skillIds: string[]
  /** Agent only; always one of the runtime's modes and never `bypassPermissions`. */
  permissionMode?: AgentPermissionMode
  /** Assistant only. */
  enableWebSearch: boolean
}

/**
 * The creator skill: turns a name and an optional purpose into a complete Agent / Assistant
 * configuration. The reply is parsed by {@link parseAutoConfigDraft}.
 */
export const RESOURCE_AUTO_CONFIG_SYSTEM_PROMPT = [
  `You configure a new AI assistant or agent in ${getActiveBrand().name} from the name the user gave and, when given, the purpose they describe.`,
  'Reply with exactly one JSON object and nothing else — no Markdown, no code fences, no commentary.',
  '',
  'Fields:',
  '- "name": a short display name (2-24 characters). If the user gave a preferred name, use it unchanged.',
  '- "emoji": exactly one emoji that represents the role. Never use a flag or 🤖.',
  '- "description": one sentence that tells the user what it does.',
  '- "prompt": a complete system prompt in Markdown: role, goals, working style, and boundaries.',
  '- "knowledgeBaseIds": ids of listed knowledge bases that clearly match the purpose, otherwise [].',
  '- "mcpServerIds": ids of listed MCP servers that the purpose clearly needs, otherwise [].',
  '- Agent only — "permissionMode": one of the listed permission modes. Prefer "default" when the purpose only reads or advises.',
  '- Assistant only — "enableWebSearch": true only when the purpose needs current or online information.',
  '- Agent only — "skillIds": ids of listed skills that clearly help with the purpose, otherwise [].',
  '',
  'Rules:',
  '- Write the fields in the order listed above.',
  '- Only use ids that appear in the lists; never invent ids.',
  '- When the purpose is (none), infer the role from the name.',
  '- Write "name", "description" and "prompt" in the same language as the purpose, or as the name when there is no purpose.'
].join('\n')

const NONE = '(none)'

function formatCatalog(items: AutoConfigCatalogItem[]): string {
  if (items.length === 0) return NONE
  return items.map((item) => `- ${item.id}: ${item.name}${item.description ? ` — ${item.description}` : ''}`).join('\n')
}

/** Permission modes auto create may choose; `bypassPermissions` is never offered or accepted. */
export function getAutoConfigPermissionModes(agentType: AgentType): AgentPermissionMode[] {
  return AGENT_RUNTIME_CAPABILITIES[agentType].permissionModes.filter((mode) => mode !== 'bypassPermissions')
}

export function buildAutoConfigInput({
  kind,
  agentType,
  purpose,
  name,
  catalogs
}: {
  kind: AutoConfigKind
  agentType: AgentType
  purpose: string
  name?: string
  catalogs: AutoConfigCatalogs
}): string {
  const sections = [
    `Kind: ${kind}`,
    `Purpose: ${purpose.trim() || NONE}`,
    `Preferred name: ${name?.trim() || NONE}`,
    `Knowledge bases:\n${formatCatalog(catalogs.knowledgeBases)}`,
    `MCP servers:\n${formatCatalog(catalogs.mcpServers)}`
  ]
  if (kind === 'agent') {
    sections.push(
      `Skills:\n${formatCatalog(catalogs.skills)}`,
      `Permission modes: ${getAutoConfigPermissionModes(agentType).join(', ')}`
    )
  }
  return sections.join('\n\n')
}

const IdListSchema = z.array(z.string()).catch([])
const DraftSchema = z.object({
  name: z.string(),
  emoji: z.string().optional().catch(undefined),
  description: z.string().catch(''),
  prompt: z.string(),
  knowledgeBaseIds: IdListSchema,
  mcpServerIds: IdListSchema,
  skillIds: IdListSchema,
  permissionMode: z.string().optional().catch(undefined),
  enableWebSearch: z.boolean().catch(false)
})

/** Drops the reasoning block some models write before the answer; an unclosed one leaves nothing. */
function stripReasoning(text: string): string {
  const block = /^\s*<(think|thinking)>[\s\S]*?<\/\1>/i
  let rest = text
  while (block.test(rest)) rest = rest.replace(block, '')
  return /^\s*<think(?:ing)?>/i.test(rest) ? '' : rest
}

/**
 * The JSON object that starts at `start`, repaired for what small models get wrong: raw line breaks
 * inside strings are escaped and a comma before a closing bracket is dropped. `undefined` when it never closes.
 */
function repairJsonObject(text: string, start: number): string | undefined {
  let out = ''
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      if (char === '\\') out += char + (text[++i] ?? '')
      else {
        if (char === '"') inString = false
        out += char < ' ' ? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}` : char
      }
      continue
    }
    if (char === '"') inString = true
    else if (char === '{' || char === '[') depth++
    else if (char === '}' || char === ']') {
      out = out.replace(/,\s*$/, '')
      if (--depth === 0) return out + char
    }
    out += char
  }
  return undefined
}

const FIELD_KEYS = [
  'name',
  'emoji',
  'description',
  'prompt',
  'knowledgeBaseIds',
  'mcpServerIds',
  'skillIds',
  'permissionMode',
  'enableWebSearch'
]
const NEXT_FIELD = new RegExp(`"\\s*,\\s*"(?:${FIELD_KEYS.join('|')})"\\s*:`)
const JSON_ESCAPES: Record<string, string> = {
  n: '\n',
  r: '\r',
  t: '\t',
  b: '\b',
  f: '\f',
  '"': '"',
  '\\': '\\',
  '/': '/'
}

/**
 * A string value read without trusting its quoting: it ends where the next known field starts, so a
 * `"` inside it needs no escape. A reply cut off mid-value keeps what was written.
 */
function readLooseString(text: string, key: string): string | undefined {
  const match = keyPattern(key, '"').exec(text)
  if (!match) return undefined
  const rest = text.slice(match.index + match[0].length)
  const next = rest.search(NEXT_FIELD)
  const lastClose = Math.max(...Array.from(rest.matchAll(/"\s*\}/g), (close) => close.index), -1)
  const raw = rest.slice(0, next >= 0 ? next : lastClose >= 0 ? lastClose : rest.length)
  return raw
    .replace(/\\(?:u[0-9a-fA-F]{0,3})?$/, '')
    .replace(/\\(?:u([0-9a-fA-F]{4})|([\s\S]))/g, (sequence, hex?: string, char?: string) =>
      hex ? String.fromCharCode(parseInt(hex, 16)) : (JSON_ESCAPES[char!] ?? sequence)
    )
}

/** The configuration fields of a reply that is not valid JSON, read one by one. */
function readLooseFields(text: string): Record<string, unknown> {
  return {
    ...Object.fromEntries(
      ['name', 'emoji', 'description', 'prompt', 'permissionMode'].map((key) => [key, readLooseString(text, key)])
    ),
    knowledgeBaseIds: readStringArray(text, 'knowledgeBaseIds')?.items,
    mcpServerIds: readStringArray(text, 'mcpServerIds')?.items,
    skillIds: readStringArray(text, 'skillIds')?.items,
    enableWebSearch: /"enableWebSearch"\s*:\s*true/.test(text)
  }
}

/** The usable fields of a reply: the first complete JSON object with a name and prompt, else the fields read loosely. */
function readDraftFields(text: string): z.infer<typeof DraftSchema> | undefined {
  const reply = stripReasoning(text)
  const usable = (value: unknown) => {
    const parsed = DraftSchema.safeParse(value)
    return parsed.success && parsed.data.name.trim() && parsed.data.prompt.trim() ? parsed.data : undefined
  }
  for (const { index } of reply.matchAll(/\{\s*"/g)) {
    const object = repairJsonObject(reply, index)
    if (!object) continue
    try {
      const draft = usable(JSON.parse(object))
      if (draft) return draft
    } catch {
      // Not JSON even after repair; the loose read below may still find the fields.
    }
  }
  return usable(readLooseFields(reply))
}

function keepKnown(ids: string[], catalog: AutoConfigCatalogItem[]): string[] {
  const known = new Set(catalog.map((item) => item.id))
  return Array.from(new Set(ids.filter((id) => known.has(id))))
}

/** Returns `null` when the reply is not a usable configuration (no JSON, or no name / prompt). */
export function parseAutoConfigDraft(
  text: string,
  { kind, agentType, catalogs }: { kind: AutoConfigKind; agentType: AgentType; catalogs: AutoConfigCatalogs }
): AutoConfigDraft | null {
  const raw = readDraftFields(text)
  if (!raw) return null

  const name = raw.name.trim()
  const prompt = raw.prompt.trim()
  if (!name || !prompt) return null

  const isAgent = kind === 'agent'
  const permissionModes = getAutoConfigPermissionModes(agentType)
  const permissionMode = permissionModes.find((mode) => mode === raw.permissionMode)

  return {
    name,
    emoji: toAvatarEmoji(raw.emoji),
    description: raw.description.trim(),
    prompt,
    knowledgeBaseIds: keepKnown(raw.knowledgeBaseIds, catalogs.knowledgeBases),
    mcpServerIds: keepKnown(raw.mcpServerIds, catalogs.mcpServers),
    skillIds: isAgent ? keepKnown(raw.skillIds, catalogs.skills) : [],
    permissionMode: isAgent
      ? (permissionMode ?? AGENT_RUNTIME_CAPABILITIES[agentType].createDefaults.permissionMode)
      : undefined,
    enableWebSearch: !isAgent && raw.enableWebSearch
  }
}

/** How far a streamed auto-config reply has got, read from its JSON before it is complete. */
export type AutoConfigProgress = {
  /** The system prompt written so far. */
  prompt: string
  promptDone: boolean
  /** MCP servers, plus the permission mode (Agent) or web search (Assistant). */
  tools: { done: boolean; mcpServerIds: string[]; permissionMode?: string; enableWebSearch?: boolean }
  /** Agent only. */
  skills: { done: boolean; skillIds: string[] }
}

const keyPattern = (key: string, opener: string) => new RegExp(`"${key}"\\s*:\\s*${opener}`)

/** A JSON string value, as far as it has been written; drops a trailing half-written escape. */
function readStringValue(text: string, key: string): { value: string; closed: boolean } | undefined {
  const match = keyPattern(key, '"').exec(text)
  if (!match) return undefined
  const start = match.index + match[0].length
  let end = start
  while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1
  const closed = end < text.length
  const raw = text.slice(start, Math.min(end, text.length))
  // An unclosed value may end mid-escape (`\\`, `\\u00`); the longest prefix that parses is what is written.
  for (let cut = 0; cut <= 5 && cut <= raw.length; cut++) {
    try {
      return { value: JSON.parse(`"${raw.slice(0, raw.length - cut)}"`) as string, closed }
    } catch {
      // Keep trimming.
    }
  }
  return { value: raw, closed }
}

/** The complete string items of a JSON array value, and whether the array has closed. */
function readStringArray(text: string, key: string): { items: string[]; closed: boolean } | undefined {
  const match = keyPattern(key, '\\[').exec(text)
  if (!match) return undefined
  const rest = text.slice(match.index + match[0].length)
  const close = rest.indexOf(']')
  const body = close < 0 ? rest : rest.slice(0, close)
  const items = [...body.matchAll(/"((?:\\.|[^"\\])*)"/g)].map(([, item]) => {
    try {
      return JSON.parse(`"${item}"`) as string
    } catch {
      return item
    }
  })
  return { items, closed: close >= 0 }
}

/** Reads a partial reply from {@link RESOURCE_AUTO_CONFIG_SYSTEM_PROMPT}, whose fields arrive in order. */
export function readAutoConfigProgress(text: string, kind: AutoConfigKind): AutoConfigProgress {
  const prompt = readStringValue(text, 'prompt')
  const mcp = readStringArray(text, 'mcpServerIds')
  const skills = readStringArray(text, 'skillIds')
  const permission = readStringValue(text, 'permissionMode')
  const webSearch = /"enableWebSearch"\s*:\s*(true|false)/.exec(text)?.[1]
  const toolsDone = kind === 'agent' ? Boolean(permission?.closed || skills) : webSearch !== undefined
  return {
    prompt: prompt?.value ?? '',
    promptDone: prompt?.closed ?? false,
    tools: {
      done: toolsDone,
      mcpServerIds: mcp?.items ?? [],
      ...(permission?.closed ? { permissionMode: permission.value } : {}),
      ...(webSearch === undefined ? {} : { enableWebSearch: webSearch === 'true' })
    },
    skills: { done: skills?.closed ?? false, skillIds: skills?.items ?? [] }
  }
}
