import { describe, expect, it } from 'vitest'

import {
  DEFAULT_LOOP_LIMITS,
  type LoopLimits,
  loopBlock,
  resultFingerprint,
  SAME_RESULT_AGAIN,
  stepLimitReached,
  toolKeepsFailing,
  WEB_FETCH_REPEATED,
  WEB_SEARCH_REPEATED,
  webSearchLimitReached
} from '../../../src/core/approval/loopGuard'
import type { CallKey, GateCall, GateFacts, TurnCallFact } from '../../../src/core/facts'

let counter = 0
const turnCall = (
  name: string,
  args: Record<string, unknown>,
  result?: { isError?: boolean; blocked?: boolean; text?: string }
): TurnCallFact => ({
  callId: `id-${++counter}`,
  callKey: `key-${counter}` as CallKey,
  name,
  args: args as TurnCallFact['args'],
  ...(result && {
    outcome: {
      isError: result.isError ?? false,
      blocked: result.blocked ?? false,
      fingerprint: resultFingerprint(result.text ?? 'ok')
    }
  })
})
const search = (query: string, result: Parameters<typeof turnCall>[2] = {}) =>
  turnCall('mcp__cherry_tools__web_search', { query }, result)
const fetchOf = (...urls: string[]) => turnCall('mcp__cherry_tools__web_fetch', { urls }, {})

/** The call being gated is the last of the turn, as the harness lists them. */
function gate(earlier: TurnCallFact[], current: TurnCallFact, limits: Partial<LoopLimits> = {}, nested = false) {
  const call: GateCall = {
    key: current.callKey,
    thread: 't' as GateCall['thread'],
    tool: current.name,
    args: current.args,
    nested
  }
  const facts: GateFacts = { plan: undefined, goalRound: false, callWindow: [], turnCalls: [...earlier, current] }
  return loopBlock(call, facts, { ...DEFAULT_LOOP_LIMITS, ...limits })
}

describe('web search guard', () => {
  // Catches the loop of the owner's screenshot: the same long query with a word added or the quotes moved, run again.
  it.each([
    ['the same words', 'oktell mrsk ivr scenario code 945'],
    ['quotes and OR added', '"oktell" "mrsk" OR "ivr" scenario code 945'],
    ['another order and case', '945 Code SCENARIO ivr mrsk Oktell'],
    ['one word added to a long query', 'oktell mrsk ivr scenario code 945 interregional']
  ])('blocks a search that repeats an earlier one: %s', (_name, query) => {
    expect(gate([search('oktell mrsk ivr scenario code 945')], search(query))).toBe(WEB_SEARCH_REPEATED)
  })

  // Catches a guard so eager that research with real refinements stops working.
  it('lets different searches through, including a refinement of a short query', () => {
    const done: TurnCallFact[] = []
    for (const query of [
      'python sort list',
      'sqlite wal checkpoint',
      'electron utility process crash',
      'python sort list performance'
    ]) {
      const next = search(query)
      expect(gate(done, next)).toBeUndefined()
      done.push(next)
    }
  })

  // Catches a failed or refused search treated as done, which would leave the model no way to try it again.
  it('does not count a failed or refused search as done', () => {
    expect(gate([search('oktell ivr scenario', { isError: true })], search('oktell ivr scenario'))).toBeUndefined()
    expect(gate([search('oktell ivr scenario', { blocked: true })], search('oktell ivr scenario'))).toBeUndefined()
  })

  // Catches a limit that counts wrongly or ignores the configured number.
  it('stops searching at the limit and not before', () => {
    const done = Array.from({ length: 4 }, (_, index) => search(`topic${index} detail${index}`))
    expect(gate(done.slice(0, 3), done[3], { webSearches: 4 })).toBeUndefined()
    expect(gate(done, search('another subject entirely'), { webSearches: 4 })).toBe(webSearchLimitReached(4))
  })

  // Catches searches issued side by side in one step: the limit counts them in call order like any others.
  it('counts the calls of one step in order', () => {
    const step = Array.from({ length: 5 }, (_, index) =>
      turnCall('web_search', { query: `topic${index} detail${index}` })
    )
    expect(step.map((call, index) => gate(step.slice(0, index), call, { webSearches: 3 }))).toEqual([
      undefined,
      undefined,
      undefined,
      webSearchLimitReached(3),
      webSearchLimitReached(3)
    ])
  })

  // Catches a page read again and again after the model got its text.
  it('blocks fetching a page that was already fetched, whatever its fragment or trailing slash', () => {
    expect(gate([fetchOf('https://example.org/a/')], fetchOf('https://example.org/a#top'))).toBe(WEB_FETCH_REPEATED)
    expect(gate([fetchOf('https://example.org/a')], fetchOf('https://example.org/b'))).toBeUndefined()
  })

  // Catches host case being taken for a different page; the path stays case-sensitive.
  it('reads a host in any case as the same page, but not a path in another case', () => {
    expect(gate([fetchOf('https://Example.ORG')], fetchOf('https://example.org/'))).toBe(WEB_FETCH_REPEATED)
    expect(gate([fetchOf('https://example.org/Page')], fetchOf('https://example.org/page'))).toBeUndefined()
  })
})

describe('general loop guard', () => {
  // Catches a loop that never repeats a search: the owner's log shows ~190 model steps in seven minutes.
  it('stops every tool at the step limit and lets 0 turn the limit off', () => {
    const done = Array.from({ length: 5 }, (_, index) => turnCall('read', { path: `f${index}` }, {}))
    expect(gate(done, turnCall('bash', { command: 'ls' }), { steps: 5 })).toBe(stepLimitReached(5))
    expect(gate(done.slice(1), turnCall('bash', { command: 'ls' }), { steps: 5 })).toBeUndefined()
    expect(gate(done, turnCall('bash', { command: 'ls' }), { steps: 0 })).toBeUndefined()
  })

  // Catches the 12 errors from one tool in the owner's log: a tool that keeps failing is not called again.
  it('stops a tool that failed five times in a row, but not after a success between', () => {
    const failed = () => turnCall('mcp__era__get_page', { id: Math.random() }, { isError: true, text: 'boom' })
    const five = Array.from({ length: 5 }, failed)
    expect(gate(five, turnCall('mcp__era__get_page', { id: 'x' }))).toBe(toolKeepsFailing(5))
    const healed = [...five.slice(0, 3), turnCall('mcp__era__get_page', { id: 'ok' }, {}), ...five.slice(3)]
    expect(gate(healed, turnCall('mcp__era__get_page', { id: 'x' }))).toBeUndefined()
    expect(gate(five, turnCall('mcp__era__other', {}))).toBeUndefined()
  })

  // Catches a call that learns nothing: the same arguments three times with one result.
  it('stops a call that gave the same result three times, not one whose result changes', () => {
    const same = Array.from({ length: 3 }, () => turnCall('bash', { command: 'tail log' }, { text: 'still running' }))
    expect(gate(same, turnCall('bash', { command: 'tail log' }))).toBe(SAME_RESULT_AGAIN)
    const changing = ['a', 'b', 'c'].map((text) => turnCall('bash', { command: 'tail log' }, { text }))
    expect(gate(changing, turnCall('bash', { command: 'tail log' }))).toBeUndefined()
    expect(gate(same.slice(1), turnCall('bash', { command: 'tail log' }))).toBeUndefined()
  })

  // Catches the guard acting on a script's nested calls, which the model cannot see or answer for.
  it('leaves nested calls and facts without turn calls alone', () => {
    const done = Array.from({ length: 6 }, () => turnCall('bash', { command: 'x' }, { text: 'same' }))
    expect(gate(done, turnCall('bash', { command: 'x' }), { steps: 2 }, true)).toBeUndefined()
    const call: GateCall = {
      key: 'k' as CallKey,
      thread: 't' as GateCall['thread'],
      tool: 'bash',
      args: {},
      nested: false
    }
    expect(
      loopBlock(call, { plan: undefined, goalRound: false, callWindow: [] }, { ...DEFAULT_LOOP_LIMITS, steps: 1 })
    ).toBeUndefined()
  })
})
