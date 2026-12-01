/**
 * The renderer half of the guard in `src/main/services/__tests__/eraVendorServices.test.ts`.
 */
import { init } from '@sentry/electron/renderer'
import { MockUsePreferenceUtils } from '@test-mocks/renderer/usePreference'
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useIsPrivacyUpdateRequired } from '@renderer/hooks/useIsPrivacyUpdateRequired'
import { entries as dataSettingsSearchEntries } from '@renderer/pages/settings/DataSettings/data.search'

import { initSentry } from '../sentry'

vi.mock('@sentry/electron/renderer', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  init: vi.fn()
}))

describe('Era Cherry services in the renderer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('__APP_BRAND__', 'era')
    vi.stubEnv('DEV', false)
    MockUsePreferenceUtils.resetMocks()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('never starts crash reporting', () => {
    initSentry()

    expect(init).not.toHaveBeenCalled()
  })

  it('does not ask an upgraded install to accept a newer Cherry privacy policy', () => {
    MockUsePreferenceUtils.setMultiplePreferenceValues({
      'app.privacy.data_collection.enabled': true,
      'app.privacy.policy_version': 'previous'
    })

    expect(renderHook(() => useIsPrivacyUpdateRequired()).result.current).toBe(false)
  })

  it('offers no statistics switch in the settings search', () => {
    expect(dataSettingsSearchEntries.map(({ anchorId }) => anchorId)).not.toContain('data-privacy-mode')
  })
})
