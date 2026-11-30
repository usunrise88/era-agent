import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

import { application } from '@application'
import { streamToFileVerified } from '@main/utils/streamToFileVerified'
import { appUpdateErrorCodes } from '@shared/ipc/errors/appUpdate'
import { IpcError } from '@shared/ipc/errors/IpcError'

import type { EraAsset } from './releases'

async function isSameFile(file: string, asset: EraAsset): Promise<boolean> {
  try {
    if ((await stat(file)).size !== asset.size) return false
  } catch {
    return false
  }
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex') === asset.sha256
}

function toDownloadError(error: unknown, signal: AbortSignal): IpcError {
  if (signal.aborted) return new IpcError(appUpdateErrorCodes.CANCELLED)
  const message = error instanceof Error ? error.message : String(error)
  const code = (error as NodeJS.ErrnoException).code
  if (message.startsWith('sha256 mismatch')) return new IpcError(appUpdateErrorCodes.CHECKSUM_MISMATCH, message)
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return new IpcError(appUpdateErrorCodes.NOT_WRITABLE, message)
  }
  return new IpcError(appUpdateErrorCodes.DOWNLOAD_FAILED, message)
}

/**
 * Saves a release's portable executable next to the running one and returns its path. The file
 * appears under its final name only once its SHA-256 matches; the body is never held in memory.
 */
export async function downloadPortable(
  asset: EraAsset,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (transferred: number) => void }
): Promise<string> {
  const target = application.getPath('app.portable_dir', asset.name)
  const running = application.getPath('app.portable_executable')
  // Windows file names are case-insensitive, and the running file cannot be replaced.
  if (!asset.sha256 || path.resolve(target).toLowerCase() === path.resolve(running).toLowerCase()) {
    throw new IpcError(appUpdateErrorCodes.UNAVAILABLE)
  }
  if (await isSameFile(target, asset)) return target

  try {
    await streamToFileVerified(asset.url, target, {
      sha256: asset.sha256,
      signal,
      onProgress: (fraction) => onProgress(Math.min(asset.size, Math.round(fraction * asset.size)))
    })
  } catch (error) {
    throw toDownloadError(error, signal)
  }
  return target
}
