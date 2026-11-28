import { DEFAULT_ASSISTANT_SETTINGS } from '@shared/data/types/assistant'
import { DEFAULT_NEUTRAL_ASSISTANT_ICON } from '@shared/utils/avatarIcon'
import { getActiveBrand, getBrandAssistantName } from '@shared/utils/brand'

import { CHERRYAI_DEFAULT_UNIQUE_MODEL_ID } from './cherryai'
import { DIALOGIST_DEFAULT_UNIQUE_MODEL_ID } from './dialogist'

export const DEFAULT_ASSISTANT_NAME = 'Cherie' as const
export const DEFAULT_ASSISTANT_EMOJI = DEFAULT_NEUTRAL_ASSISTANT_ICON
export const DEFAULT_ASSISTANT_PROMPT = '' as const

export function getDefaultAssistantNameForLocale(locale?: string | null): string {
  return getBrandAssistantName(locale, getActiveBrand())
}

export function getDefaultAssistantSeedModelId(): string {
  return getActiveBrand().features.dialogistAuth ? DIALOGIST_DEFAULT_UNIQUE_MODEL_ID : CHERRYAI_DEFAULT_UNIQUE_MODEL_ID
}

export const DEFAULT_ASSISTANT_SEED = {
  name: DEFAULT_ASSISTANT_NAME,
  emoji: DEFAULT_ASSISTANT_EMOJI,
  prompt: DEFAULT_ASSISTANT_PROMPT,
  description: '',
  modelId: getDefaultAssistantSeedModelId(),
  settings: DEFAULT_ASSISTANT_SETTINGS
} as const
