import { describe, expect, it } from 'vitest'

import { dialogistCompaction } from './durableCompaction'

const dialogist = { providerId: 'dialogist' }
const native = (contextWindow: number) => ({ provider: 'cherry-gateway/abc', id: 'dialogist/qwen4', contextWindow })

/** Durable compacts above `window - reserveTokens`, and in the background `backgroundTokens` below that. */
function thresholds(window: number, override: ReturnType<typeof dialogistCompaction>) {
  const { reserveTokens = 16_384, backgroundTokens = 32_768 } =
    override.compaction?.modelOverrides?.['cherry-gateway/abc/dialogist/qwen4'] ?? {}
  return { blocking: window - reserveTokens, background: window - reserveTokens - backgroundTokens }
}

describe('dialogistCompaction', () => {
  it('keeps the shares of the window that 128K gets by default, on the 512K window', () => {
    // At 128K Durable compacts at 114,688 (87.5%) and in the background at 81,920 (62.5%).
    expect(thresholds(524_288, dialogistCompaction(dialogist, native(524_288)))).toEqual({
      blocking: 458_752,
      background: 327_680
    })
  })

  it('leaves a window of 128K or less to Durable, whose thresholds are sized for it', () => {
    expect(dialogistCompaction(dialogist, native(131_072))).toEqual({})
    expect(dialogistCompaction(dialogist, native(65_536))).toEqual({})
  })

  it("leaves another provider's model to Durable's defaults", () => {
    expect(dialogistCompaction({ providerId: 'openai' }, native(1_048_576))).toEqual({})
  })
})
