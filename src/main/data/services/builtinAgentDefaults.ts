import { t } from '@main/i18n'
import { BUILTIN_AGENT_ROLE, type BuiltinAgentRole } from '@shared/ai/builtinAgent'
import {
  type AgentConfiguration,
  type AgentType,
  AgentTypeSchema,
  sanitizeAgentConfiguration
} from '@shared/data/api/schemas/agents'
import type { LanguageVarious } from '@shared/data/preference/preferenceTypes'
import { getActiveBrand } from '@shared/utils/brand'

export interface BuiltinAgentDefaults {
  name: string
  type: AgentType
  configuration: AgentConfiguration
  disabledTools?: readonly string[]
}

/**
 * Era presents its built-in assistant as the General Agent; every other role and brand keeps the packaged name.
 *
 * @param language defaults to the current app language, which is only readable once preferences are up
 */
export function brandBuiltinAgentName(role: BuiltinAgentRole, language?: LanguageVarious): string | undefined {
  if (getActiveBrand().id !== 'era' || role !== BUILTIN_AGENT_ROLE.ASSISTANT) return undefined
  return t('agent.builtin.cherry_assistant.general_name', undefined, language)
}

export function parseBuiltinAgentDefaults(
  role: BuiltinAgentRole,
  definition: { name?: string; type?: unknown; configuration?: unknown; disabledTools?: readonly string[] }
): BuiltinAgentDefaults {
  const { data: configuration, invalidKeys } = sanitizeAgentConfiguration(definition.configuration)
  if (!configuration || invalidKeys.length > 0) {
    throw new Error(`Builtin Agent package configuration is invalid for ${role}: ${invalidKeys.join(', ') || '<root>'}`)
  }

  const type = AgentTypeSchema.safeParse(definition.type)
  if (!type.success) {
    throw new Error(`Builtin Agent package type is invalid for ${role}`)
  }

  return {
    name: definition.name?.trim() || 'Built-in Agent',
    type: type.data,
    configuration: { ...configuration, builtin_role: role },
    ...(definition.disabledTools ? { disabledTools: definition.disabledTools } : {})
  }
}
