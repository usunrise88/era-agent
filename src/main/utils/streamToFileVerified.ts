import crypto from 'node:crypto'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web'

import { net } from 'electron'

import { createPreparedAtomicWriteStream, ensureDir } from '@main/utils/file'
import { AbsoluteFilePathSchema } from '@shared/types/file'

/**
 * Stream `url` into `dest`, verifying sha256 as the bytes go by. Writes through
 * `${dest}.tmp` and renames only after the digest matches, so a failed or cancelled
 * attempt leaves nothing for a later readiness probe to mistake for a real file.
 *
 * The digest replaces the size floor the download path used to rely on: a truncated
 * response, an LFS pointer and a captive-portal page all fail it, and unlike a floor
 * it also catches a corrupted body of exactly the right length.
 */
export async function streamToFileVerified(
  url: string,
  dest: string,
  options: { sha256: string; signal: AbortSignal; onProgress?: (fraction: number) => void }
): Promise<void> {
  const { sha256, signal, onProgress } = options
  const response = await net.fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`)

  const total = Number(response.headers.get('content-length')) || 0
  const hash = crypto.createHash('sha256')
  const target = AbsoluteFilePathSchema.parse(dest)
  let received = 0
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      hash.update(chunk)
      if (total > 0) onProgress?.(received / total)
      callback(null, chunk)
    }
  })

  await ensureDir(AbsoluteFilePathSchema.parse(path.dirname(dest)))
  const writer = createPreparedAtomicWriteStream(target, async (prepared) => {
    const digest = hash.digest('hex')
    if (digest !== sha256) {
      await prepared.abort()
      throw new Error(`sha256 mismatch for ${url}: expected ${sha256}, got ${digest}`)
    }
    await prepared.commit()
  })

  // net.fetch's body is the DOM ReadableStream; Readable.fromWeb wants the
  // node:stream/web flavour — same runtime object, divergent lib types.
  const webStream = response.body as unknown as NodeWebReadableStream<Uint8Array>
  await pipeline(Readable.fromWeb(webStream), meter, writer, { signal })
  onProgress?.(1)
}
