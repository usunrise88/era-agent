import { describe, expect, it } from 'vitest'

import type { Model } from '@shared/data/types/model'
import type { Provider } from '@shared/data/types/provider'

import { providerIdOfModelId, resolveUnavailableModelReason, unavailableModelMessageKey } from '../unavailable'

const model = {
  id: 'dialogist::qwen-3.8-27b',
  providerId: 'dialogist',
  apiModelId: 'qwen-3.8-27b',
  name: 'Qwen 3.8 27B',
  capabilities: [],
  supportsStreaming: true,
  isEnabled: true,
  isHidden: false
} satisfies Model

const provider = { id: 'dialogist', name: 'Dialogist', isEnabled: true } as Provider
const disabledProvider = { ...provider, isEnabled: false } as Provider

describe('resolveUnavailableModelReason', () => {
  it('reports nothing when the configured model resolves and both sides are enabled', () => {
    expect(resolveUnavailableModelReason({ model, modelId: model.id, providers: [provider] })).toBeUndefined()
  })

  it('reports nothing when no model is configured at all', () => {
    // A fresh install has no default: that is a first choice, not a broken default.
    expect(resolveUnavailableModelReason({ model: undefined, modelId: null, providers: [provider] })).toBeUndefined()
  })

  it('names the disabled provider even though the model record itself is enabled', () => {
    expect(resolveUnavailableModelReason({ model, modelId: model.id, providers: [disabledProvider] })).toBe(
      'provider_disabled'
    )
  })

  it('names the disabled provider when only the id is known and the model record is gone', () => {
    expect(resolveUnavailableModelReason({ model: undefined, modelId: model.id, providers: [disabledProvider] })).toBe(
      'provider_disabled'
    )
  })

  it('reads the provider from the requested id, which the model record cannot override', () => {
    expect(
      resolveUnavailableModelReason({
        model: { ...model, providerId: 'elsewhere' },
        modelId: model.id,
        providers: [disabledProvider]
      })
    ).toBe('provider_disabled')
  })

  it('names the disabled model when the provider is enabled', () => {
    expect(
      resolveUnavailableModelReason({
        model: { ...model, isEnabled: false },
        modelId: model.id,
        providers: [provider]
      })
    ).toBe('model_disabled')
  })

  it('does not accuse a model record that omits the flag, since only an explicit off state is a cause', () => {
    const flaglessModel = { ...model, isEnabled: undefined } as unknown as Model

    expect(
      resolveUnavailableModelReason({ model: flaglessModel, modelId: model.id, providers: [provider] })
    ).toBeUndefined()
  })

  it('asks for a provisioning refresh when the configured model no longer exists', () => {
    expect(resolveUnavailableModelReason({ model: undefined, modelId: model.id, providers: [provider] })).toBe(
      'model_missing'
    )
  })

  it('stays silent while the owning provider has not loaded, instead of guessing it is disabled', () => {
    expect(resolveUnavailableModelReason({ model, modelId: model.id, providers: [] })).toBeUndefined()
  })
})

describe('providerIdOfModelId', () => {
  it('extracts the provider from a UniqueModelId and rejects malformed ids', () => {
    expect(providerIdOfModelId('dialogist::qwen-3.8-27b')).toBe('dialogist')
    expect(providerIdOfModelId('no-separator')).toBeNull()
    expect(providerIdOfModelId(null)).toBeNull()
  })
})

describe('unavailableModelMessageKey', () => {
  it('names the managed organization gateway when its provider is off', () => {
    expect(unavailableModelMessageKey('provider_disabled', 'dialogist')).toBe(
      'chat.model_unavailable.provider_disabled'
    )
  })

  it('uses the plain provider wording for a third-party vendor', () => {
    // Claiming the organization's gateway is off because OpenAI is off would be a lie.
    expect(unavailableModelMessageKey('provider_disabled', 'openai')).toBe('chat.model_unavailable.provider_off')
    expect(unavailableModelMessageKey('provider_disabled', null)).toBe('chat.model_unavailable.provider_off')
  })

  it('maps the model reasons to their own catalog keys', () => {
    expect(unavailableModelMessageKey('model_disabled', 'dialogist')).toBe('chat.model_unavailable.model_disabled')
    expect(unavailableModelMessageKey('model_missing', 'dialogist')).toBe('chat.model_unavailable.model_missing')
  })
})
