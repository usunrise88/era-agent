import { describe, expect, it } from 'vitest'

import type { Model } from '@shared/data/types/model'

import { DEFAULT_AGENT_CONTEXT_WINDOW, resolveAgentContextWindow } from '../agentContextWindow'

const modelWith = (contextWindow: unknown) => ({ id: 'p::m', contextWindow }) as unknown as Model

describe('resolveAgentContextWindow', () => {
  it('defaults to 128K (131,072) when no valid positive window is declared', () => {
    expect(DEFAULT_AGENT_CONTEXT_WINDOW).toBe(131_072)
    expect(resolveAgentContextWindow(modelWith(undefined))).toBe(131_072)
    expect(resolveAgentContextWindow(modelWith(0))).toBe(131_072)
    expect(resolveAgentContextWindow(modelWith(-1))).toBe(131_072)
    expect(resolveAgentContextWindow(modelWith(Number.NaN))).toBe(131_072)
  })

  it('keeps a declared positive window', () => {
    expect(resolveAgentContextWindow(modelWith(128_000))).toBe(128_000)
    expect(resolveAgentContextWindow(modelWith(262_144))).toBe(262_144)
  })
})
