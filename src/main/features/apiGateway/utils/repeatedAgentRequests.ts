import { createHash } from 'node:crypto'

/**
 * A fault in reading a reply can leave an agent asking the model the very same thing forever, and each
 * ask is billed. The cap sits above the agent runtimes' own retries (Claude Code makes up to ten).
 */
export const MAX_IDENTICAL_AGENT_REQUESTS = 12
// A repeat after a longer pause is someone trying again, not a loop.
const IDLE_RESET_MS = 10 * 60_000

const recent = new Map<string, { count: number; at: number }>()

type Turn = { role?: string }
type RequestBody = { messages?: Turn[]; input?: unknown; contents?: unknown; tools?: unknown[] }

/**
 * Counts an agent loop's requests by their conversation; requests without tools are not a loop's.
 * @returns false once a session has sent the same conversation too many times
 */
export function admitAgentRequest(sessionId: string, model: string, body: unknown, now = Date.now()): boolean {
  const { messages, input, contents, tools } = body as RequestBody
  if (!tools?.length) return true
  for (const [key, entry] of recent) if (now - entry.at > IDLE_RESET_MS) recent.delete(key)
  // Instructions are left out: they may carry the time of day.
  const turns = messages?.filter(({ role }) => role !== 'system' && role !== 'developer') ?? input ?? contents
  const digest = createHash('sha256')
    .update(JSON.stringify([model, turns]))
    .digest('base64')
  const key = `${sessionId}:${digest}`
  const count = (recent.get(key)?.count ?? 0) + 1
  recent.set(key, { count, at: now })
  return count <= MAX_IDENTICAL_AGENT_REQUESTS
}
