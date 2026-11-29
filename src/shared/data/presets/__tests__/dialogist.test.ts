import { describe, expect, it } from 'vitest'

import {
  DIALOGIST_DEFAULT_MODEL_ID,
  DIALOGIST_DEFAULT_MODEL_NAME,
  resolveDialogistModelDisplayName,
  resolveDialogistModelGroup
} from '../dialogist'

describe('resolveDialogistModelDisplayName', () => {
  it('hides the gateway alias behind the model it actually serves', () => {
    // The gateway reports `qwen3.6` but that alias is Qwen 3.8 27B.
    expect(resolveDialogistModelDisplayName('qwen3.6')).toBe('Qwen 3.8 27B')
  })

  it('keeps the retired id readable while the gateway still serves it', () => {
    expect(resolveDialogistModelDisplayName('qwen-3.8-27b')).toBe('Qwen 3.8 27B')
  })

  it('falls back to the id so a future gateway model still appears in the list', () => {
    expect(resolveDialogistModelDisplayName('some-future-model')).toBe('some-future-model')
  })

  it('covers the fallback id provisioning uses when the gateway omits a default', () => {
    expect(resolveDialogistModelDisplayName(DIALOGIST_DEFAULT_MODEL_ID)).toBe(DIALOGIST_DEFAULT_MODEL_NAME)
  })
})

describe('resolveDialogistModelGroup', () => {
  it('groups a known alias under its family rather than the raw id', () => {
    expect(resolveDialogistModelGroup('qwen3.6', 'fallback')).toBe('Qwen')
  })

  it('uses the caller fallback for an unknown id', () => {
    expect(resolveDialogistModelGroup('unknown-model', 'fallback')).toBe('fallback')
  })
})
