/**
 * Strips secrets from everything that goes into a report archive. Unlike `redactSecretText`, which
 * drops the rest of a line, this keeps the surrounding text and JSON structure readable.
 */
import { REDACTED } from '@shared/utils/redaction'

export const OMITTED_CONTENT = '<omitted: may contain chat text>'

/** Shorter configured values would blank ordinary words all over the logs. */
const MIN_LITERAL_LENGTH = 6

/**
 * Matched against the last dotted segment of a key, lowercased, without `-` and `_`.
 * `runtimeResumeToken` is a local session id, not a credential.
 */
const SECRET_KEY =
  /secret|password|passwd|passphrase|credential|cookie|authorization|apikey|accesskey|privatekey|encryptkey|encryptionkey|signingkey|sessionkey|signature|(?<!resume)token$|^auth$|^pass$|^pwd$|^jwt$|^sig$/
// Plural `…tokens` is usually a count or usage object, so only text under it is a secret.
const TOKEN_LIST_KEY = /tokens$/
const ENV_KEY = /^(env|envvars|environment|environmentvariables)$/
const HEADERS_KEY = /headers$/
const SAFE_HEADER =
  /^(accept|accept-encoding|cache-control|content-length|content-type|date|retry-after|server|user-agent|cf-ray|x-request-id|request-id|x-ratelimit-.*|anthropic-ratelimit-.*)$/i
/** Request and answer bodies in log metadata, left out unless the user adds chat records. */
const CONTENT_KEYS = new Set([
  'completion',
  'content',
  'inputs',
  'instructions',
  'messages',
  'outputs',
  'prompt',
  'prompts',
  'query',
  'reasoning',
  'requestBody',
  'requestBodyValues',
  'response',
  'systemPrompt',
  'text'
])

const TEXT_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, REDACTED],
  // Credentials inside addresses, proxies included, with or without a scheme.
  // The lengths are bounded so that a long unbroken blob cannot make these quadratic.
  [/(\/\/)(?!<redacted>)[^\s/\\?#"'<>]{1,512}@/g, `$1${REDACTED}@`],
  [/(^|[\s"'=(])[^\s:/@"'=(]{1,128}:[^\s/@"']{1,256}@(?=[\w.-]{1,253}:\d{2,5}\b)/g, `$1${REDACTED}@`],
  // A quoted value goes whole, spaces included; before the header rule, which stops at a quote.
  [
    /((?:password|passwd|passphrase|secret|api[_-]?key|token)\s*[:=]\s*)(["'])(?!<redacted>)[^"'\r\n]*\2/gi,
    `$1$2${REDACTED}$2`
  ],
  // Header lines quoted in messages: the whole value goes, up to the closing quote or line end.
  [
    /\b((?:proxy-)?authorization|set-cookie|cookie|x-api-key|x-goog-api-key|api-key)((?:\\?["'])?\s*[:=]\s*(?:\\?["'])?)(?!<redacted>)[^\r\n"'\\{}[\]]+/gi,
    `$1$2${REDACTED}`
  ],
  [/\b(bearer)\s+(?!<redacted>)[A-Za-z0-9._~+/=-]{6,}/gi, `$1 ${REDACTED}`],
  [/\b(Basic)\s+(?=[A-Za-z0-9+/=]*[A-Z0-9+/=])[A-Za-z0-9+/=]{8,}/g, `$1 ${REDACTED}`],
  [/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g, REDACTED],
  [/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}/g, REDACTED],
  [/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/g, REDACTED],
  [/\bdmcp_[A-Za-z0-9_-]{4,}/g, REDACTED],
  [
    /\b(?:gh[pousr]_|github_pat_|glpat-|hf_|gsk_|r8_|xai-|pplx-|tvly-|nvapi-|AIza|ya29\.|xox[abprs]-)[A-Za-z0-9_.-]{10,}/g,
    REDACTED
  ],
  [/\bAKIA[0-9A-Z]{16}\b/g, REDACTED],
  // Yandex Cloud and MWS API keys.
  [/\bAQVN[A-Za-z0-9_-]{35,}/g, REDACTED],
  [/\bv1\.mws[A-Za-z0-9._-]{20,}/g, REDACTED],
  [/\b\d{6,12}:AA[A-Za-z0-9_-]{30,}/g, REDACTED],
  // Query parameters whose names are too short to redact in prose.
  [
    /([?&](?:key|code|sig|auth|x-amz-signature|x-amz-credential|x-amz-security-token)=)(?!<redacted>)[^&#\s"'\\]+/gi,
    `$1${REDACTED}`
  ],
  // `--api-key abc` on a command line.
  [
    /(--?(?:api-?key|token|secret|password|passwd|auth-token|access-token|client-secret)\s+)(?![-<])[^\s"']+/gi,
    `$1${REDACTED}`
  ],
  // `name=value` and `"name":"value"`. Short numbers after `token` are counters, not secrets.
  [
    /((?:password|passwd|pwd|passphrase|client[_-]?secret|secret(?:[_-]?access)?(?:[_-]?key)?|access[_-]?key(?:[_-]?id)?|(?:api|private|session|encrypt|signing)[_-]?key|code[_-]?verifier|signature)(?:\\?["'])?\s*[:=]\s*(?:\\?["'])?)(?!<redacted>)[^\s"'\\&;,<>{}()[\]]+/gi,
    `$1${REDACTED}`
  ],
  [
    /(token(?:\\?["'])?\s*[:=]\s*(?:\\?["'])?)(?!<redacted>|(?:\d{1,7}|null|undefined|true|false)\b)[^\s"'\\&;,<>{}()[\]]+/gi,
    `$1${REDACTED}`
  ]
]

const normalizeKey = (key: string) =>
  key
    .slice(key.lastIndexOf('.') + 1)
    .toLowerCase()
    .replaceAll(/[-_]/g, '')

export const isSecretKey = (key: string): boolean => SECRET_KEY.test(normalizeKey(key))
const isTokenList = (key: string, value: unknown) =>
  TOKEN_LIST_KEY.test(normalizeKey(key)) &&
  (Array.isArray(value) ? value.some((item) => typeof item === 'string') : typeof value === 'string' && value !== '')
export const isSafeHeader = (name: string): boolean => SAFE_HEADER.test(name)

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype

const hasSecretValue = (value: unknown) =>
  typeof value === 'string' ? value !== '' : value !== null && typeof value === 'object'

export interface ArchiveRedactor {
  text(value: string): string
  /** A deep copy with secrets removed; `omitContent` also drops request and answer bodies. */
  value(value: unknown, options?: { omitContent?: boolean }): unknown
  /** One JSONL line. Returns the input itself when there is nothing to remove. */
  line(line: string, options?: { omitContent?: boolean }): string
}

/** `knownSecrets` are the values configured in this app; they are removed whatever they look like. */
export function createArchiveRedactor(knownSecrets: Iterable<string> = []): ArchiveRedactor {
  // Longest first, so a secret containing another is not left half visible.
  const literals = [...new Set(knownSecrets)]
    .filter((secret) => secret.length >= MIN_LITERAL_LENGTH)
    .flatMap((secret) => [...new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)])])
    .sort((a, b) => b.length - a.length)

  const text = (value: string): string => {
    let result = value
    for (const literal of literals) result = result.replaceAll(literal, REDACTED)
    for (const [pattern, replacement] of TEXT_RULES) result = result.replace(pattern, replacement)
    return result
  }

  const walk = (value: unknown, omitContent: boolean): unknown => {
    if (typeof value === 'string') {
      // Headers and bodies are often stored as JSON text; redact them by structure too.
      if (/^\s*[[{]/.test(value)) {
        try {
          const parsed: unknown = JSON.parse(value)
          const redacted = JSON.stringify(walk(parsed, omitContent))
          return redacted === JSON.stringify(parsed) ? value : redacted
        } catch {
          return text(value)
        }
      }
      return text(value)
    }
    if (Array.isArray(value)) return value.map((item) => walk(item, omitContent))
    if (value === null || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [text(key), entry(key, item, omitContent)]))
  }

  const entry = (key: string, value: unknown, omitContent: boolean): unknown => {
    if (omitContent && CONTENT_KEYS.has(key) && hasSecretValue(value)) return OMITTED_CONTENT
    if ((isSecretKey(key) && hasSecretValue(value)) || isTokenList(key, value)) return REDACTED
    const name = normalizeKey(key)
    const parsed = typeof value === 'string' && HEADERS_KEY.test(name) ? tryParseObject(value) : value
    if (isPlainObject(parsed) && (ENV_KEY.test(name) || HEADERS_KEY.test(name))) {
      const keep = HEADERS_KEY.test(name) ? isSafeHeader : () => false
      const masked = Object.fromEntries(
        Object.entries(parsed).map(([field, item]) => [field, keep(field) ? walk(item, omitContent) : REDACTED])
      )
      return typeof value === 'string' ? JSON.stringify(masked) : masked
    }
    return walk(value, omitContent)
  }

  const redactValue = (value: unknown, options: { omitContent?: boolean } = {}) =>
    walk(value, options.omitContent ?? false)

  return {
    text,
    value: redactValue,
    line(line, options) {
      const body = line.replace(/\r?\n$/, '')
      let parsed: unknown
      try {
        parsed = JSON.parse(body)
      } catch {
        return text(line)
      }
      const redacted = JSON.stringify(redactValue(parsed, options))
      return redacted === JSON.stringify(parsed) ? line : redacted + line.slice(body.length)
    }
  }
}

function tryParseObject(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}
