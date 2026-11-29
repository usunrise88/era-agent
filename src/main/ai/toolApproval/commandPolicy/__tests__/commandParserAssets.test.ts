import { expect, it, vi } from 'vitest'

import { application } from '@application'
import { t } from '@main/i18n'

import { evaluateCommandPolicy } from '../policyEvaluator'

// Catch a missing packaged grammar turning the default-allow policy into an unconditional allow.
it('blocks shell execution when the grammar assets cannot be loaded', async () => {
  vi.mocked(application.getPath).mockImplementation(() => '/missing-command-parser-assets')
  const result = await evaluateCommandPolicy({ command: 'git status', dialect: 'bash' })
  expect(result).toMatchObject({
    effect: 'deny',
    hits: [],
    // Assert through the translator: the app language is brand-dependent (Era starts in
    // Russian), so a hardcoded English fragment would pin this test to one brand.
    reason: t('command_approval.configuration_error')
  })
})
