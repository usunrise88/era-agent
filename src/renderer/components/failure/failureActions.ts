/**
 * What each kind of failure offers to do, shared by the message card, the inline notice and the
 * toast. The words come from `failure.<kind>.title|hint`.
 */
import { createElement } from 'react'

import i18n from '@renderer/i18n/resolver'
import { ipcApi } from '@renderer/ipc'
import { openSettingsTab } from '@renderer/services/mainWindowNavigation'
import { toast } from '@renderer/services/toast'
import type { SettingsPath } from '@shared/data/types/settingsPath'
import { DIAGNOSTIC_DESCRIPTION_MAX_BYTES, diagnosticDescriptionByteLength } from '@shared/utils/diagnostics'
import { classifyFailure, type FailureKind, type FailureSource, toFailureFacts } from '@shared/utils/failure'

export type FailureActionId =
  | 'sign_in'
  | 'retry'
  | 'check'
  | 'profile'
  | 'provider_settings'
  | 'proxy_settings'
  | 'mcp_settings'
  | 'data_settings'

/** The first action is the main one; `retry` shows only where the caller can retry. */
const FAILURE_ACTIONS: Readonly<Record<FailureKind, readonly FailureActionId[]>> = {
  dialogist_signed_out: ['sign_in', 'retry', 'check'],
  dialogist_refresh: ['retry', 'sign_in', 'check'],
  dialogist_login: ['sign_in', 'check'],
  forbidden: ['profile', 'check'],
  model_key: ['provider_settings', 'check'],
  provider_setup: ['provider_settings', 'retry'],
  model_quota: ['provider_settings', 'retry'],
  model_no_tools: [],
  rate_limit: ['retry'],
  model_unavailable: ['retry', 'check'],
  service_unavailable: ['retry', 'check'],
  timeout: ['retry', 'check'],
  context_overflow: [],
  offline: ['retry', 'check'],
  network: ['retry', 'check'],
  proxy: ['proxy_settings', 'retry', 'check'],
  certificate: ['proxy_settings', 'check'],
  disk_full: ['data_settings', 'retry'],
  mcp: ['mcp_settings', 'check'],
  web_session: ['sign_in', 'check'],
  atlas_not_configured: ['check', 'profile'],
  atlas_kb_unavailable: ['check', 'profile'],
  atlas_kb_inactive: [],
  atlas_source_exists: [],
  atlas_name_taken: [],
  atlas_file_too_large: [],
  atlas_unsupported_file: [],
  atlas_bad_archive: [],
  atlas_no_files: [],
  atlas_job_running: ['retry'],
  atlas_page_fetch: ['retry'],
  atlas_chunk_quota: [],
  atlas_query_quota: [],
  atlas_invalid_request: [],
  unknown: ['retry', 'check']
}

export const failureActions = (kind: FailureKind, canRetry: boolean): FailureActionId[] =>
  FAILURE_ACTIONS[kind].filter((action) => action !== 'retry' || canRetry)

export const FAILURE_ACTION_LABEL_KEYS: Readonly<Record<FailureActionId, string>> = {
  sign_in: 'failure.action.sign_in',
  retry: 'common.retry',
  check: 'connection_check.action.open',
  profile: 'failure.action.profile',
  provider_settings: 'error.diagnosis.go_to_settings',
  proxy_settings: 'error.diagnosis.go_to_settings',
  mcp_settings: 'error.diagnosis.go_to_settings',
  data_settings: 'error.diagnosis.go_to_settings'
}

/** The original text for "Details": the message, and the server's answer when it says more. */
export function failureDetails(error: unknown): string {
  if (typeof error === 'string') return error
  const message = error instanceof Error ? error.message : (error as { message?: unknown } | null)?.message
  const text = typeof message === 'string' && message ? message : toFailureFacts(error).text
  const body = (error as { responseBody?: unknown } | null)?.responseBody
  return typeof body === 'string' && body && !text.includes(body) ? `${text}\n${body}` : text
}

/** A sign-in that failed for no reason of the network is reported as a failed sign-in. */
export function loginFailureKind(error: unknown): FailureKind {
  const kind = classifyFailure(error, 'dialogist')
  const ownWords: FailureKind[] = ['offline', 'network', 'timeout', 'proxy', 'certificate', 'disk_full']
  return ownWords.includes(kind) ? kind : 'dialogist_login'
}

export async function openConnectionCheck(): Promise<void> {
  const { default: ConnectionCheckPopup } = await import('@renderer/components/connectionCheck/ConnectionCheckPopup')
  void ConnectionCheckPopup.show({})
}

/** Opens the error report with the failure already described. */
export async function openFailureReport(description: string, chatTopicId?: string): Promise<void> {
  // Loaded on demand: the popup stack is not needed to show a failure.
  const { DoctorPopup } = await import('@renderer/components/doctor')
  let initialDescription = description
  while (diagnosticDescriptionByteLength(initialDescription) > DIAGNOSTIC_DESCRIPTION_MAX_BYTES) {
    initialDescription = initialDescription.slice(0, Math.floor(initialDescription.length * 0.9))
  }
  void DoctorPopup.show({ initialPanel: 'report', initialDescription, ...(chatTopicId && { chatTopicId }) })
}

export interface FailureActionContext {
  retry?: () => void | Promise<void>
  providerId?: string
  /** Retry opens the sign-in first when signed out, and repeats only once it has succeeded. */
  signInFirst?: boolean
}

const SETTINGS_PATHS: Partial<Record<FailureActionId, SettingsPath>> = {
  profile: '/settings/profile',
  proxy_settings: '/settings/general',
  mcp_settings: '/settings/mcp/servers',
  data_settings: '/settings/data'
}

async function signIn(): Promise<boolean> {
  const result = await ipcApi.request('dialogist.auth.login', undefined)
  if (result.outcome === 'failed') {
    showFailureToast(result.error ?? '', { kind: loginFailureKind(result.error ?? '') })
  }
  return result.outcome === 'signed-in'
}

export async function runFailureAction(action: FailureActionId, context: FailureActionContext = {}): Promise<void> {
  if (action === 'retry') {
    if (context.signInFirst) {
      const { phase } = await ipcApi.request('dialogist.auth.get_state')
      if (phase !== 'signed-in' && !(await signIn())) return
    }
    return context.retry?.()
  }
  if (action === 'check') return openConnectionCheck()
  if (action === 'sign_in') {
    await signIn()
    return
  }
  if (action === 'provider_settings') {
    openSettingsTab(
      context.providerId ? `/settings/provider?id=${encodeURIComponent(context.providerId)}` : '/settings/provider'
    )
    return
  }
  const path = SETTINGS_PATHS[action]
  if (path) openSettingsTab(path)
}

export interface FailureToastOptions extends FailureActionContext {
  source?: FailureSource
  kind?: FailureKind
  /** What did not work, e.g. "Could not upload the file"; the cause then reads below it. */
  operation?: string
}

/** Long enough to read and act on, but it does not stay over the page's controls for good. */
const FAILURE_TOAST_MS = 20_000

/** A second way out under a toast's text: a second button would squeeze the text to a column. */
export const toastLink = (text: string, label: string, onClick: () => void) =>
  createElement(
    'span',
    null,
    createElement('span', { className: 'block' }, text),
    createElement('button', { type: 'button', className: 'cursor-pointer text-link hover:underline', onClick }, label)
  )

/** The toast for a failed operation that has no place of its own to show it. */
export function showFailureToast(error: unknown, options: FailureToastOptions = {}): void {
  const kind = options.kind ?? classifyFailure(error, options.source)
  const title = i18n.t(`failure.${kind}.title`)
  const hint = i18n.t(`failure.${kind}.hint`)
  const details = failureDetails(error)
  const [action] = failureActions(kind, Boolean(options.retry))
  const { operation } = options
  toast.error({
    key: `failure:${operation ?? ''}:${kind}`,
    title: operation ?? title,
    description: toastLink(
      operation && kind !== 'unknown' ? `${title}. ${hint}` : hint,
      i18n.t('error_report.action'),
      () => void openFailureReport(`${title}\n${details}`)
    ),
    details: details || undefined,
    timeout: FAILURE_TOAST_MS,
    ...(action && {
      action: {
        label: i18n.t(FAILURE_ACTION_LABEL_KEYS[action]),
        onClick: () => void runFailureAction(action, options)
      }
    })
  })
}
