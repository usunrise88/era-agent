import type { GateCall, GateFacts, TurnCallFact } from '../facts'

/** What one turn may do before the model is told to stop and answer; `steps` 0 turns the step limit off. */
export type LoopLimits = { readonly steps: number; readonly webSearches: number }
export const DEFAULT_LOOP_LIMITS: LoopLimits = { steps: 200, webSearches: 15 }

/** Queries this alike (shared words over all words) count as the same search. */
const SAME_QUERY_AT = 0.8
/** A tool that failed this many calls in a row is not called again. */
const FAILING_AT = 5
/** A call whose last this many runs gave one result is not run again. */
const SAME_RESULT_AT = 3

const WEB_LOOP_REPEAT_PREFIX = 'Web search stopped (repeat):'
const WEB_LOOP_LIMIT_PREFIX = 'Web search stopped (limit):'

export const WEB_SEARCH_REPEATED = `${WEB_LOOP_REPEAT_PREFIX} nearly the same search already ran in this turn, so it was not run again. Use the results you have, open a page with web_fetch, or tell the user plainly that what they need was not found.`
export const WEB_FETCH_REPEATED = `${WEB_LOOP_REPEAT_PREFIX} this page was already fetched in this turn. Use what it returned, or tell the user plainly that it did not hold what they need.`
export const webSearchLimitReached = (limit: number): string =>
  `${WEB_LOOP_LIMIT_PREFIX} ${limit} searches already ran in this turn. Do not search again: answer now from what you found and say what is still unknown.`
export const stepLimitReached = (limit: number): string =>
  `Step limit reached: this turn already made ${limit} tool calls. Do not call more tools: answer now with what you have and say what is unfinished; the user can ask you to continue.`
export const toolKeepsFailing = (count: number): string =>
  `This tool failed ${count} times in a row in this turn, so it was not called again. Do not retry it: use another approach or tell the user exactly what failed.`
export const SAME_RESULT_AGAIN = `This exact call already gave the same result ${SAME_RESULT_AT} times in this turn, so it was not run again. Change approach or report what blocks you.`

/** A short stand-in for a result, enough to tell whether two runs of a call gave the same one. */
export const resultFingerprint = (text: string): string => `${text.length}:${text.slice(0, 200)}:${text.slice(-200)}`

const isTool = (name: string, tool: string): boolean => name === tool || name.endsWith(`__${tool}`)

const field = (args: GateCall['args'], key: string): unknown =>
  typeof args === 'object' && args !== null && !Array.isArray(args)
    ? (args as { readonly [key: string]: unknown })[key]
    : undefined

/** Lower-case words of a query; quotes, punctuation, order and the OR/AND operators do not tell queries apart. */
function queryWords(query: string): Set<string> {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return new Set(words.filter((word) => word !== 'or' && word !== 'and'))
}

function sameQuery(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false
  let shared = 0
  for (const word of a) if (b.has(word)) shared++
  return shared / (a.size + b.size - shared) >= SAME_QUERY_AT
}

/** Core has no `URL`: the same page is the same address without its fragment, trailing slash or host case. */
function normalizedUrl(url: string): string {
  return url
    .trim()
    .replace(/#.*$/s, '')
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, (origin) => origin.toLowerCase())
    .replace(/\/$/, '')
}

const urlsOf = (args: GateCall['args']): string[] => {
  const urls = field(args, 'urls')
  return Array.isArray(urls) ? urls.filter((url): url is string => typeof url === 'string').map(normalizedUrl) : []
}

/** The turn's calls before this one; the harness lists them up to and including it, or with later calls of its step. */
function earlierCalls(call: GateCall, calls: readonly TurnCallFact[]): readonly TurnCallFact[] {
  for (let at = calls.length - 1; at >= 0; at--) if (calls[at].callKey === call.key) return calls.slice(0, at)
  return calls
}

/** A search the model repeats, or only a different wording of, is not run again; the answer is the web half of it. */
function webBlock(call: GateCall, earlier: readonly TurnCallFact[], limits: LoopLimits): string | undefined {
  const search = isTool(call.tool, 'web_search')
  if (!search && !isTool(call.tool, 'web_fetch')) return undefined
  const sameTool = earlier.filter((item) => isTool(item.name, search ? 'web_search' : 'web_fetch'))
  const done = sameTool.filter((item) => !item.outcome?.isError && !item.outcome?.blocked)
  if (!search) {
    const fetched = new Set(done.flatMap((item) => urlsOf(item.args)))
    const urls = urlsOf(call.args)
    return urls.length > 0 && urls.every((url) => fetched.has(url)) ? WEB_FETCH_REPEATED : undefined
  }
  if (sameTool.length >= limits.webSearches) return webSearchLimitReached(limits.webSearches)
  const query = field(call.args, 'query')
  if (typeof query !== 'string') return undefined
  const words = queryWords(query)
  return done.some((item) => {
    const before = field(item.args, 'query')
    return typeof before === 'string' && sameQuery(words, queryWords(before))
  })
    ? WEB_SEARCH_REPEATED
    : undefined
}

const argsKey = (args: GateCall['args']): string => JSON.stringify(args)

/**
 * A model going round in circles gets a short refusal that sends it to answer, in every turn and whatever its
 * reasoning mode: too many steps, a search or page it already has, a tool that keeps failing, a call that keeps
 * giving the same result. A refusal is the tool's result, so the turn goes on and the model can end it with an answer.
 */
export function loopBlock(call: GateCall, facts: GateFacts, limits: LoopLimits): string | undefined {
  if (call.nested || !facts.turnCalls) return undefined
  const earlier = earlierCalls(call, facts.turnCalls)
  if (limits.steps > 0 && earlier.length >= limits.steps) return stepLimitReached(limits.steps)
  const web = webBlock(call, earlier, limits)
  if (web !== undefined) return web

  const sameTool = earlier.filter((item) => item.name === call.tool && !item.outcome?.blocked)
  let failing = 0
  for (let i = sameTool.length - 1; i >= 0 && sameTool[i].outcome?.isError; i--) failing++
  if (failing >= FAILING_AT) return toolKeepsFailing(failing)

  const key = argsKey(call.args)
  const same = sameTool.filter((item) => item.outcome && argsKey(item.args) === key).slice(-SAME_RESULT_AT)
  return same.length === SAME_RESULT_AT &&
    same.every((item) => item.outcome?.fingerprint === same[0].outcome?.fingerprint)
    ? SAME_RESULT_AGAIN
    : undefined
}
