import fs from 'node:fs'
import path from 'node:path'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, describe, expect, it, vi } from 'vitest'

import type * as CherryStudioUi from '@cherrystudio/ui'
import i18n from '@renderer/i18n/resolver'
import type { InstalledSkill } from '@shared/data/types/agent'

import { SkillLauncherProvider, useSkillLauncher } from '../useSkillLauncher'

// The real dialog and the real catalogs: which Agent does the sentence name?
vi.mock('@cherrystudio/ui', async (importOriginal) => importOriginal<typeof CherryStudioUi>())
vi.mock('@renderer/data/hooks/useDataApi', () => ({ useMutation: () => ({ trigger: vi.fn() }) }))

const disabledSkill = { id: 'skill-1', name: 'Writer', isGlobalEnabled: false } as InstalledSkill

function LaunchButton() {
  const launchSkill = useSkillLauncher()
  return (
    <button type="button" onClick={() => void launchSkill(disabledSkill)}>
      Launch
    </button>
  )
}

describe('enable-Skill confirmation in the Era build', () => {
  afterAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  it.each([
    ['en-US', 'Writer must be globally enabled before General Agent can use it.'],
    ['ru-RU', 'Навык Writer должен быть включён глобально, прежде чем Общий агент сможет его использовать.']
  ])('names the built-in assistant as the Agent list does in %s', async (language, sentence) => {
    await i18n.changeLanguage(language)
    const user = userEvent.setup()
    render(
      <SkillLauncherProvider>
        <LaunchButton />
      </SkillLauncherProvider>
    )

    await user.click(screen.getByRole('button', { name: 'Launch' }))

    expect(screen.getByText(sentence)).toBeInTheDocument()
  })

  // The renderer has its own copy of the name Main gives the Agent; the two must not drift.
  it('keeps the name identical to the one Main gives the Agent, in every language', () => {
    const key = 'agent.builtin.cherry_assistant.general_name'
    const read = (file: string) => JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'))[key]

    for (const locale of fs.readdirSync(path.resolve('src/main/i18n/locales'))) {
      expect(read(`src/renderer/i18n/locales/${locale}`), locale).toBe(read(`src/main/i18n/locales/${locale}`))
    }
  })
})
