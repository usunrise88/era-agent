/** What a report archive says about how the app is set up, and which secrets it must never repeat. */
import { app } from 'electron'

import { application } from '@application'
import { agentChannelService } from '@data/services/AgentChannelService'
import { mcpServerService } from '@data/services/McpServerService'
import { providerService } from '@data/services/ProviderService'
import { loggerService } from '@logger'
import { isPortable } from '@main/core/platform'
import { UpgradeChannel } from '@shared/data/preference/preferenceTypes'

import { type ArchiveRedactor, isSafeHeader, isSecretKey } from './redaction'
import type { DiagnosticWarning } from './types'

const logger = loggerService.withContext('DiagnosticSettingsSnapshot')

const MAX_SETTING_CHARS = 2000
/** Who the user is and what they wrote, rather than how the app is set up. */
const PERSONAL_SETTING = /^app\.user\./
const WRITTEN_BY_USER = /prompt|custom_css/

function readSafely<T>(warnings: Set<DiagnosticWarning>, read: () => T, fallback: T): T {
  try {
    return read()
  } catch (error) {
    warnings.add('settings_unavailable')
    logger.warn('Failed to read settings for a report', {
      errorName: error instanceof Error ? error.name : typeof error
    })
    return fallback
  }
}

/** Every string stored under a secret-named key, at any depth. */
function addSecretValues(value: unknown, secrets: string[], secret = false): void {
  if (typeof value === 'string') {
    if (secret) secrets.push(value)
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, item] of Object.entries(value)) addSecretValues(item, secrets, secret || isSecretKey(key))
}

/**
 * The secrets configured in this app, from each place that stores them. `complete` is false when one
 * could not be read; the report is still built, as the pattern rules apply regardless.
 */
export function collectKnownSecrets(): { secrets: string[]; complete: boolean } {
  const secrets: string[] = []
  const warnings = new Set<DiagnosticWarning>()

  const sources: ReadonlyArray<() => void> = [
    () => {
      const preferences = application.get('PreferenceService').getAll()
      addSecretValues(preferences, secrets)
      const proxy = preferences['app.proxy.url']
      if (proxy && URL.canParse(proxy)) secrets.push(decodeURIComponent(new URL(proxy).password))
    },
    () => {
      for (const { id } of providerService.list({})) {
        secrets.push(...providerService.getApiKeys(id).map(({ key }) => key))
        addSecretValues(providerService.getAuthConfig(id), secrets)
      }
    },
    () => {
      for (const server of mcpServerService.list({}).items) {
        addSecretValues(server.env, secrets)
        for (const [name, value] of Object.entries(server.headers ?? {})) {
          // `Bearer <token>`: the token alone is what shows up elsewhere.
          if (!isSafeHeader(name)) secrets.push(value, value.slice(value.lastIndexOf(' ') + 1))
        }
      }
    },
    () => {
      for (const channel of agentChannelService.listChannels()) addSecretValues(channel.config, secrets)
    }
  ]
  for (const source of sources) readSafely(warnings, source, undefined)

  return { secrets, complete: warnings.size === 0 }
}

function describePreferences(redactor: ArchiveRedactor): unknown {
  const entries = Object.entries(application.get('PreferenceService').getAll())
    .filter(([key]) => !PERSONAL_SETTING.test(key))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => {
      const length = JSON.stringify(value)?.length ?? 0
      if (WRITTEN_BY_USER.test(key) && typeof value === 'string' && value) return [key, `<omitted: ${length} chars>`]
      return [key, length > MAX_SETTING_CHARS ? `<omitted: ${length} chars>` : value]
    })
  return redactor.value(Object.fromEntries(entries))
}

function describeProviders(redactor: ArchiveRedactor): unknown {
  return redactor.value(
    providerService.list({}).map((provider) => ({
      id: provider.id,
      name: provider.name,
      presetProviderId: provider.presetProviderId,
      isEnabled: provider.isEnabled,
      signIn: provider.authType,
      endpoints: provider.endpointConfigs,
      keys: { total: provider.apiKeys.length, enabled: provider.apiKeys.filter((key) => key.isEnabled).length }
    }))
  )
}

const SECRET_FLAG = /^--?[\w-]*(key|token|secret|password|passwd|auth|credential)[\w-]*$/i

/** `--token abc` puts the secret in its own argument, where no key name sits next to it. */
const maskFlagValues = (args: readonly string[]) =>
  args.map((argument, index) => (index > 0 && SECRET_FLAG.test(args[index - 1]) ? '<redacted>' : argument))

function describeMcpServers(redactor: ArchiveRedactor): unknown {
  return redactor.value(
    mcpServerService.list({}).items.map((server) => ({
      name: server.name,
      type: server.type,
      isActive: server.isActive,
      baseUrl: server.baseUrl,
      registryUrl: server.registryUrl,
      command: server.command,
      args: server.args && maskFlagValues(server.args),
      env: server.env,
      headers: server.headers
    }))
  )
}

export function collectSettingsEntries(
  redactor: ArchiveRedactor,
  warnings: Set<DiagnosticWarning>
): { name: string; content: string }[] {
  const sources = [
    ['settings/preferences.json', describePreferences],
    ['settings/providers.json', describeProviders],
    ['settings/mcp-servers.json', describeMcpServers]
  ] as const
  return sources.flatMap(([name, describe]) => {
    const value = readSafely(warnings, () => describe(redactor), undefined)
    return value === undefined ? [] : [{ name, content: `${JSON.stringify(value, null, 2)}\n` }]
  })
}

/** Which Era the report came from: its packaging and the releases it follows. */
export function describeDistribution(): { buildType: string; updateChannel: string } {
  const preferences = application.get('PreferenceService')
  return {
    buildType: isPortable ? 'portable' : app.isPackaged ? 'installer' : 'development',
    updateChannel:
      preferences.get('app.dist.test_plan.enabled') === true
        ? preferences.get('app.dist.test_plan.channel') || UpgradeChannel.RC
        : UpgradeChannel.LATEST
  }
}
