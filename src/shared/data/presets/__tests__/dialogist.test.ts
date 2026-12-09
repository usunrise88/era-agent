import { describe, expect, it } from 'vitest'

import {
  DIALOGIST_DEFAULT_MODEL_ID,
  DIALOGIST_DEFAULT_MODEL_NAME,
  dialogistMiniAppId,
  findDialogistModelPreset,
  findDialogistProductByUrl,
  isDialogistMiniAppId,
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

describe('Dialogist product addresses', () => {
  const products = [
    { id: 'forge', url: 'https://apps.example.test/forge/' },
    { id: 'forge-lab', url: 'https://apps.example.test/forge-lab' },
    { id: 'atlas', url: 'https://atlas.example.test' }
  ]
  const owner = (link: string) => findDialogistProductByUrl(products, link)?.id

  it('picks the product by origin and, where products share one, by the whole path segment', () => {
    expect(owner('https://atlas.example.test/kb/1?x=2')).toBe('atlas')
    expect(owner('https://apps.example.test/forge/agents/7')).toBe('forge')
    expect(owner('https://apps.example.test/forge-lab/runs')).toBe('forge-lab')
  })

  it('claims no address outside the product origins', () => {
    expect(owner('https://atlas.example.test.evil.test/')).toBeUndefined()
    expect(owner('http://atlas.example.test/')).toBeUndefined()
    expect(owner('not a url')).toBeUndefined()
  })

  it('names a mini app id the shared cache key template accepts', () => {
    const id = dialogistMiniAppId('second.chain:v2')
    expect(id).toMatch(/^[\w-]+$/)
    expect(isDialogistMiniAppId(id)).toBe(true)
    expect(isDialogistMiniAppId('chatgpt')).toBe(false)
  })
})

describe('the Qwen 4 preset', () => {
  it('has the 512K window the gateway serves, not the 1M of the model card', () => {
    expect(findDialogistModelPreset(DIALOGIST_DEFAULT_MODEL_ID)?.limits?.contextWindow).toBe(524_288)
  })
})
