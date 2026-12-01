import { describe, expect, it } from 'vitest'

import { IpcError, IpcErrorCode } from '@shared/ipc/errors/IpcError'

import { classifyFailure, type FailureKind, type FailureSource, PROVIDER_SETUP_MARK } from '../failure'

type Case = [label: string, error: unknown, source: FailureSource, expected: FailureKind]

/** As `net.fetch`, Node and the AI SDK word them, and as they cross IPC or get saved on a message. */
const cases: Case[] = [
  ['signed out', { name: 'DialogistAuthRequiredError', message: 'x' }, 'dialogist_model', 'dialogist_signed_out'],
  ['gateway 401', { message: 'Invalid token', statusCode: 401 }, 'dialogist_model', 'dialogist_signed_out'],
  ['other provider 401', { message: 'Incorrect API key', statusCode: 401 }, 'model', 'model_key'],
  ['a 401 from elsewhere', { message: 'Unauthorized', status: 401 }, 'app', 'unknown'],
  ['gateway 403', { message: 'Forbidden', statusCode: 403 }, 'dialogist_model', 'forbidden'],
  ['429', { message: 'Too Many Requests', statusCode: 429 }, 'dialogist_model', 'rate_limit'],
  ['exhausted quota stays billing', { message: 'insufficient_quota', statusCode: 429 }, 'model', 'model_quota'],
  ['quota of the Dialogist gateway', { message: 'insufficient_quota', statusCode: 429 }, 'dialogist_model', 'unknown'],
  [
    'an empty NeuralDeep wallet, as the agent runtime words it',
    '402: {"error":{"message":"Кошелёк пуст (0,00 ₽)","code":"402"}}',
    'model',
    'model_quota'
  ],
  [
    'a Yandex folder left empty, in any language',
    `Yandex AI Studio: укажите ID каталога в настройках провайдера. ${PROVIDER_SETUP_MARK}`,
    'model',
    'provider_setup'
  ],
  [
    'MWS refusing tools for a model',
    '400: {"error":{"code":"TOOL_CALLING_UNSUPPORTED","message":"tools are not accepted"}}',
    'model',
    'model_no_tools'
  ],
  ['MWS context overflow', '400: {"error":{"code":"CONTEXT_EXCEEDED","message":"x"}}', 'model', 'context_overflow'],
  ['MWS rate limit', '429: {"error":{"code":"RATE_LIMITED","message":"Too Many Requests"}}', 'model', 'rate_limit'],
  ['model 503', { message: 'Service Unavailable', statusCode: 503 }, 'dialogist_model', 'model_unavailable'],
  ['status only in the text', 'HTTP 500 from upstream', 'dialogist_model', 'model_unavailable'],
  [
    'an agent runtime message that opens with the status',
    { name: 'Error', message: '500: {"error":{"message":"upstream worker crashed"}}', streamStage: 'response-stream' },
    'dialogist_model',
    'model_unavailable'
  ],
  ['gateway timeout', { message: 'Gateway Timeout', statusCode: 504 }, 'dialogist_model', 'timeout'],
  [
    'aborted by a timeout signal',
    new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
    'model',
    'timeout'
  ],
  [
    'context overflow',
    { message: "This model's maximum context length is 8192 tokens, however you requested 9000", statusCode: 400 },
    'model',
    'context_overflow'
  ],
  ['offline', new Error('net::ERR_INTERNET_DISCONNECTED'), 'model', 'offline'],
  ['refused', new Error('net::ERR_CONNECTION_REFUSED'), 'model', 'network'],
  ['proxy tunnel', new Error('net::ERR_TUNNEL_CONNECTION_FAILED'), 'model', 'proxy'],
  ['proxy auth', { message: 'Proxy Authentication Required', statusCode: 407 }, 'model', 'proxy'],
  ['self-signed certificate', new Error('net::ERR_CERT_AUTHORITY_INVALID'), 'dialogist_model', 'certificate'],
  [
    'certificate behind fetch failed',
    new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'SELF_SIGNED_CERT_IN_CHAIN' }) }),
    'mcp',
    'certificate'
  ],
  ['disk full', Object.assign(new Error('write failed'), { code: 'ENOSPC' }), 'app', 'disk_full'],
  ['database full', new Error('SqliteError: database or disk is full'), 'model', 'disk_full'],
  [
    'refresh refused by a broken server',
    new Error('Failed to refresh Dialogist access token', {
      cause: new Error('Dialogist token endpoint returned 500')
    }),
    'dialogist',
    'dialogist_refresh'
  ],
  [
    'refresh failed for lack of network',
    { message: 'Failed to refresh Dialogist access token', cause: 'Error: net::ERR_NAME_NOT_RESOLVED' },
    'dialogist_model',
    'network'
  ],
  ['MCP server', new Error('MCP server connection closed'), 'mcp', 'mcp'],
  ['an unexplained error', new Error('flux capacitor drifted'), 'model', 'unknown']
]

describe('classifyFailure', () => {
  it.each(cases)('%s', (_label, error, source, expected) => {
    expect(classifyFailure(error, source)).toBe(expected)
  })

  describe('Atlas', () => {
    const answer = (status: number, code: string, message: string) =>
      new IpcError(IpcErrorCode.INTERNAL, message, { status, code })

    it.each<[string, unknown, FailureKind]>([
      ['daily searches', answer(429, 'quota_exceeded', 'spent'), 'atlas_query_quota'],
      ['indexed volume', answer(409, 'quota_exceeded', 'reached'), 'atlas_chunk_quota'],
      ['a registered address', answer(409, 'source_exists', 'registered'), 'atlas_source_exists'],
      [
        'a switched-off base',
        answer(409, 'http_error', 'Knowledge base is deactivated; reactivate it'),
        'atlas_kb_inactive'
      ],
      ['an oversized file', answer(413, 'http_error', "File 'plan.pdf' exceeds 20 MB"), 'atlas_file_too_large'],
      ['an indexing job', "Unsupported file type '.xyz'. Supported: ['.md'].", 'atlas_unsupported_file'],
      ['a refused right', answer(403, 'http_error', 'Admin role required'), 'forbidden'],
      ['an ended session', answer(401, 'http_error', 'Session has ended'), 'dialogist_signed_out'],
      ['a server fault', answer(500, 'internal_error', 'Internal server error'), 'service_unavailable'],
      // Nothing is claimed about a code the app does not know.
      ['an unknown code', answer(409, 'made_up_code', 'Something new happened'), 'unknown']
    ])('names %s', (_label, error, expected) => {
      expect(classifyFailure(error, 'atlas')).toBe(expected)
    })
  })

  it('takes the kind main already named over what the message alone would say', () => {
    const error = new IpcError(IpcErrorCode.INTERNAL, 'Failed to issue Dialogist product token', {
      failure: 'forbidden'
    })

    expect(classifyFailure(error, 'atlas')).toBe('forbidden')
  })
})
