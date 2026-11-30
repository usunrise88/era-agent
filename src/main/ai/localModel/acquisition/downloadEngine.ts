import crypto from 'node:crypto'
import path from 'node:path'

import { net } from 'electron'

import { loggerService } from '@logger'
import { atomicWriteFile, ensureDir } from '@main/utils/file'
import { streamToFileVerified } from '@main/utils/streamToFileVerified'
import { AbsoluteFilePathSchema } from '@shared/types/file'

const logger = loggerService.withContext('localModelDownloadEngine')

export { streamToFileVerified }

/**
 * The one way bytes enter the local-model directories: try each mirror in turn,
 * stream to a temp file while hashing, and only rename into place once the digest
 * matches. Everything downloadable — model files and the shared runtime tarball —
 * goes through {@link withMirrorFallback} and {@link streamToFileVerified}.
 */

/**
 * Run `attempt` against each URL until one succeeds. A mirror that is unreachable and
 * one that serves corrupt bytes fail identically here, so a bad-but-live mirror can
 * never make the whole download terminal while another mirror still has good bytes —
 * which is why verification belongs inside the attempt rather than after this loop.
 *
 * Abort is not a mirror failure: a cancelled download must stop, not walk the rest of
 * the list re-issuing requests that will be aborted too.
 */
export async function withMirrorFallback<T>(
  urls: readonly string[],
  signal: AbortSignal,
  label: string,
  attempt: (url: string) => Promise<T>
): Promise<T> {
  let lastError: unknown
  for (const url of urls) {
    try {
      return await attempt(url)
    } catch (error) {
      if (signal.aborted) throw error
      lastError = error
      logger.warn(`mirror failed for ${label}, trying next`, { url, error: String(error) })
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`failed to download ${label} from every mirror`)
}

/**
 * Fetch `url` as text and verify its sha256. For the small config files whose bytes are
 * transformed before landing on disk, where streaming to a file would only mean writing
 * something that is not the artifact anyway.
 */
export async function fetchTextVerified(
  url: string,
  options: { sha256: string; signal: AbortSignal }
): Promise<string> {
  const response = await net.fetch(url, { signal: options.signal })
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
  const body = Buffer.from(await response.arrayBuffer())
  const digest = crypto.createHash('sha256').update(body).digest('hex')
  if (digest !== options.sha256) {
    throw new Error(`sha256 mismatch for ${url}: expected ${options.sha256}, got ${digest}`)
  }
  return body.toString('utf8')
}

/** Write `text` to `dest` through a temp file, so a crash mid-write cannot leave a
 * half-written file that looks installed. */
export async function writeFileAtomic(dest: string, text: string): Promise<void> {
  await ensureDir(AbsoluteFilePathSchema.parse(path.dirname(dest)))
  await atomicWriteFile(AbsoluteFilePathSchema.parse(dest), text)
}
