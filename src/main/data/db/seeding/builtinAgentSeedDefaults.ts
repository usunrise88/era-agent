import { app } from 'electron'

import { brandBuiltinAgentName, parseBuiltinAgentDefaults } from '@data/services/builtinAgentDefaults'
import { BUILTIN_AGENT_ROLE } from '@shared/ai/builtinAgent'
import { DEFAULT_NEUTRAL_ASSISTANT_ICON, DEFAULT_NEUTRAL_SUPPORT_ICON } from '@shared/utils/avatarIcon'
import { getActiveBrand } from '@shared/utils/brand'

import assistantDefinition from '../../../../../resources/builtin-agents/cherry-assistant/agent.json'
import supportDefinition from '../../../../../resources/builtin-agents/cherry-support/agent.json'

// Embed the package defaults so database startup does not depend on reading a resource file.
const seedDefinitions = {
  [BUILTIN_AGENT_ROLE.ASSISTANT]: assistantDefinition,
  [BUILTIN_AGENT_ROLE.SUPPORT]: supportDefinition
}

function getSeedLocale(): 'en-US' | 'zh-CN' {
  try {
    return app.getPreferredSystemLanguages()[0]?.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US'
  } catch {
    return 'en-US'
  }
}

export function loadBuiltinAgentSeedDefaults(role: keyof typeof seedDefinitions, locale = getSeedLocale()) {
  const {
    name,
    type,
    configuration,
    disabled_tools: disabledTools
  }: {
    name: Record<typeof locale, string>
    type: string
    configuration: unknown
    disabled_tools?: string[]
  } = seedDefinitions[role]
  const brand = getActiveBrand()
  // Seeding precedes preferences, so a branded name uses the brand's startup language.
  const resolvedName =
    brandBuiltinAgentName(role, brand.defaultLanguage) ??
    (brand.id === 'cherry' ? name[locale] : role === BUILTIN_AGENT_ROLE.SUPPORT ? brand.supportAgentName : brand.name)
  const resolvedConfiguration =
    brand.id === 'era' && configuration && typeof configuration === 'object'
      ? {
          ...configuration,
          avatar: role === BUILTIN_AGENT_ROLE.SUPPORT ? DEFAULT_NEUTRAL_SUPPORT_ICON : DEFAULT_NEUTRAL_ASSISTANT_ICON
        }
      : configuration
  return parseBuiltinAgentDefaults(role, {
    name: resolvedName,
    type,
    configuration: resolvedConfiguration,
    disabledTools
  })
}
