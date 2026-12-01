/**
 * The one reading of a failure into what the person can be told. Message recognition is
 * `classifyErrorCategory`'s; this adds what Era words differently: the Dialogist sign-in,
 * Atlas answers, certificates, being offline and a full disk.
 */
import { classifyErrorCategory, extractHttpStatus, isProxyErrorMessage } from './errorCategory'

export const FAILURE_KINDS = [
  'dialogist_signed_out',
  'dialogist_refresh',
  'dialogist_login',
  'forbidden',
  'model_key',
  'provider_setup',
  'model_quota',
  'model_no_tools',
  'rate_limit',
  'model_unavailable',
  'service_unavailable',
  'timeout',
  'context_overflow',
  'offline',
  'network',
  'proxy',
  'certificate',
  'disk_full',
  'mcp',
  'web_session',
  'atlas_not_configured',
  'atlas_kb_unavailable',
  'atlas_kb_inactive',
  'atlas_source_exists',
  'atlas_name_taken',
  'atlas_file_too_large',
  'atlas_unsupported_file',
  'atlas_bad_archive',
  'atlas_no_files',
  'atlas_job_running',
  'atlas_page_fetch',
  'atlas_chunk_quota',
  'atlas_query_quota',
  'atlas_invalid_request',
  /** Nothing is claimed about the cause; the original text is what there is to show. */
  'unknown'
] as const

export type FailureKind = (typeof FAILURE_KINDS)[number]

/**
 * Ends the message of a request refused for a missing folder or project: agent runtimes hand
 * only the message on, in whatever language it was written.
 */
export const PROVIDER_SETUP_MARK = '[provider_project_required]'

/** Where the failed request went: a 401 or a 5xx means something different at each. */
export type FailureSource = 'dialogist' | 'dialogist_model' | 'model' | 'atlas' | 'mcp' | 'app'

export const isFailureKind = (value: unknown): value is FailureKind =>
  typeof value === 'string' && (FAILURE_KINDS as readonly string[]).includes(value)

export interface FailureFacts {
  /** Names, messages, codes, response bodies and causes, one per line. */
  text: string
  status?: number
  /** A service's own error code, such as the `error` field of an Atlas answer. */
  code?: string
  finishReason?: string
  /** A kind named where more was known than survives IPC. */
  kind?: FailureKind
}

const TEXT_FIELDS = ['name', 'message', 'code', 'responseBody', 'detail'] as const
const CAUSE_FIELDS = ['cause', 'lastError', 'originalError'] as const
const MAX_CAUSE_DEPTH = 4

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined

const asStatus = (value: unknown): number | undefined => {
  const status = typeof value === 'string' ? Number(value) : value
  return typeof status === 'number' && Number.isInteger(status) && status >= 100 && status < 600 ? status : undefined
}

/** Reads thrown errors, serialized message errors and IPC errors (`data` carries status and code). */
export function toFailureFacts(error: unknown): FailureFacts {
  const lines = new Set<string>()
  const visit = (value: unknown, depth: number) => {
    if (typeof value === 'string') {
      lines.add(value)
      return
    }
    const record = asRecord(value)
    if (!record || depth > MAX_CAUSE_DEPTH) return
    for (const field of TEXT_FIELDS) {
      const text = record[field]
      if (typeof text === 'string' && text) lines.add(text)
    }
    for (const field of CAUSE_FIELDS) visit(record[field], depth + 1)
  }
  visit(error, 0)

  const record = asRecord(error)
  const data = asRecord(record?.data)
  const last = asRecord(record?.lastError)
  const status =
    asStatus(record?.statusCode) ?? asStatus(record?.status) ?? asStatus(data?.status) ?? asStatus(last?.statusCode)
  const code = data?.code ?? record?.code
  const kind = data?.failure ?? record?.failureKind
  const finishReason = record?.finishReason
  return {
    text: [...lines].join('\n'),
    ...(status !== undefined && { status }),
    ...(typeof code === 'string' && { code }),
    ...(typeof finishReason === 'string' && { finishReason }),
    ...(isFailureKind(kind) && { kind })
  }
}

const DISK_FULL =
  /\benospc\b|\bedquot\b|no space left on device|sqlite_full|database or disk is full|err_file_no_space|not enough (?:disk )?space on the disk/
const SIGNED_OUT =
  /dialogistauthrequirederror|not signed in to dialogist|dialogist id session (?:is )?(?:required|unavailable|not available)/
const REFRESH_FAILED = /failed to refresh dialogist access token/
const CERTIFICATE =
  /err_(?:cert|ssl)_|self[_ -]signed|cert_has_expired|cert_not_yet_valid|cert_altname|certificate_verify_failed|unable_to_verify_leaf_signature|unable to verify the first certificate|unable to get (?:local )?issuer certificate|certificate has expired/
const OFFLINE = /err_internet_disconnected|enetunreach|enetdown|err_network_io_suspended/
const TIMEOUT = /timed ?out|\btimeout\b|timeouterror|etimedout|err_timed_out|err_connection_timed_out/
/** MWS's code, and the sentences other OpenAI-compatible hosts answer tools with. */
const NO_TOOLS = /tool_calling_unsupported|does not support (?:tools|function calling|tool calling)/

const ATLAS_CODES: Readonly<Record<string, FailureKind>> = {
  atlas_not_configured: 'atlas_not_configured',
  source_exists: 'atlas_source_exists',
  file_too_large: 'atlas_file_too_large',
  name_taken: 'atlas_name_taken',
  validation_error: 'atlas_invalid_request',
  llm_rate_limited: 'rate_limit',
  internal_error: 'service_unavailable'
}

/** Sentences Atlas sends without a code of their own, from its answers and indexing jobs. */
const ATLAS_SENTENCES: ReadonlyArray<readonly [RegExp, FailureKind]> = [
  [/atlas is not enabled or configured/, 'atlas_not_configured'],
  [/knowledge base is deactivated/, 'atlas_kb_inactive'],
  [/knowledge base name already exists/, 'atlas_name_taken'],
  [/knowledge base not found|knowledge base '[^']*' is not available/, 'atlas_kb_unavailable'],
  [/indexing job is already queued or running/, 'atlas_job_running'],
  [/invalid zip archive/, 'atlas_bad_archive'],
  [/no ingestible files/, 'atlas_no_files'],
  [
    /exceeds (?:the )?(?:maximum allowed size of )?\d+ mb|has more than \d+ entries|mb uncompressed/,
    'atlas_file_too_large'
  ],
  [/unsupported file type/, 'atlas_unsupported_file'],
  [/crawl4ai failed/, 'atlas_page_fetch'],
  [/chunk quota/, 'atlas_chunk_quota']
]

function classifyAtlas(text: string, status: number | undefined, code: string | undefined): FailureKind | null {
  // One code, two limits: a day's searches (429) and the domain's indexed volume.
  if (code === 'quota_exceeded') return status === 429 ? 'atlas_query_quota' : 'atlas_chunk_quota'
  if (code && Object.hasOwn(ATLAS_CODES, code)) return ATLAS_CODES[code]
  return ATLAS_SENTENCES.find(([sentence]) => sentence.test(text))?.[1] ?? null
}

export function classifyFailure(error: unknown, source: FailureSource = 'app'): FailureKind {
  const facts = toFailureFacts(error)
  if (facts.kind) return facts.kind

  const text = facts.text.toLowerCase()
  if (text.includes(PROVIDER_SETUP_MARK)) return 'provider_setup'
  if (DISK_FULL.test(text)) return 'disk_full'
  if (SIGNED_OUT.test(text)) return 'dialogist_signed_out'
  if (source === 'atlas') {
    const kind = classifyAtlas(text, facts.status, facts.code)
    if (kind) return kind
  }
  if (CERTIFICATE.test(text)) return 'certificate'
  if (facts.status === 407 || isProxyErrorMessage(text)) return 'proxy'
  if (OFFLINE.test(text)) return 'offline'

  // Line by line: agent runtimes put the status at the start of the message, after the name here.
  const status =
    facts.status ??
    facts.text
      .split('\n')
      .map(extractHttpStatus)
      .find((found) => found !== undefined)
  if (status === 408 || status === 504) return 'timeout'
  if (source === 'model' && NO_TOOLS.test(text)) return 'model_no_tools'
  const category = classifyErrorCategory({ text, status, finishReason: facts.finishReason })
  const transport = category === 'network' || category === 'stream'
  if (REFRESH_FAILED.test(text) && !transport && category !== 'proxy') return 'dialogist_refresh'

  switch (category) {
    case 'context_length':
      return 'context_overflow'
    case 'auth':
      if (source === 'model') return 'model_key'
      if (source === 'mcp') return 'mcp'
      // A 401 from anywhere else says nothing about the Dialogist session.
      return source === 'app' ? 'unknown' : 'dialogist_signed_out'
    case 'permission':
      return 'forbidden'
    case 'rate_limit':
      return 'rate_limit'
    case 'quota':
      // The account with the provider; Dialogist budgets have no words of their own yet.
      return source === 'model' ? 'model_quota' : 'unknown'
    case 'server':
      return source === 'model' || source === 'dialogist_model' ? 'model_unavailable' : 'service_unavailable'
    case 'proxy':
      return 'proxy'
    case 'network':
    case 'stream':
      return TIMEOUT.test(text) ? 'timeout' : 'network'
    case 'mcp':
      return TIMEOUT.test(text) ? 'timeout' : 'mcp'
    default:
      return TIMEOUT.test(text) ? 'timeout' : 'unknown'
  }
}
