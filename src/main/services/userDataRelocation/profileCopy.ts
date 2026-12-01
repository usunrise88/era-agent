// Listing, copying and comparing the folders of an own-profile migration. The source is only read.

import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

import { loggerService } from '@logger'

import { isErrno, normalizeForCompare, resolveExistingAncestor } from './validation'

const logger = loggerService.withContext('ProfileCopy')

// The copy can need more than the source occupies, and the new profile must have room to start.
const FREE_SPACE_SAFETY_FACTOR = 1.2

export interface ProfileFile {
  size: number
  atime: Date
  mtime: Date
}

/** Keys are paths relative to the listed root; directories precede their contents. */
export interface ProfileTree {
  files: Map<string, ProfileFile>
  directories: Map<string, number>
  bytes: number
}

/** Symlinks are followed, so the copy never points back into the folder it came from. */
export async function listTree(root: string, skipTopLevel: (name: string) => boolean): Promise<ProfileTree> {
  const tree: ProfileTree = { files: new Map(), directories: new Map(), bytes: 0 }

  const walk = async (relative: string, ancestors: ReadonlySet<string>): Promise<void> => {
    const directory = path.join(root, relative)
    const names = await fsp.readdir(directory).catch((error) => {
      if (isErrno(error, 'ENOENT')) return []
      throw error
    })
    for (const name of names.sort()) {
      if (!relative && skipTopLevel(name)) continue
      const child = path.join(relative, name)
      let stat: fs.Stats
      try {
        stat = await fsp.stat(path.join(root, child))
      } catch (error) {
        if (['ENOENT', 'ENOTDIR', 'ELOOP'].some((code) => isErrno(error, code))) {
          logger.warn('Skipping a broken link or vanished entry', { path: path.join(root, child) })
          continue
        }
        throw error
      }
      if (stat.isFile()) {
        tree.files.set(child, { size: stat.size, atime: stat.atime, mtime: stat.mtime })
        tree.bytes += stat.size
      } else if (stat.isDirectory()) {
        const real = normalizeForCompare(await fsp.realpath(path.join(root, child)))
        if (ancestors.has(real)) continue
        tree.directories.set(child, stat.mode & 0o777)
        await walk(child, new Set(ancestors).add(real))
      }
    }
  }

  if (fs.existsSync(root)) await walk('', new Set([normalizeForCompare(await fsp.realpath(root))]))
  return tree
}

export async function copyTree(
  source: string,
  destination: string,
  tree: ProfileTree,
  onBytes: (bytes: number) => void
): Promise<void> {
  await fsp.mkdir(destination, { recursive: true })
  for (const [relative, mode] of tree.directories) {
    await fsp.mkdir(path.join(destination, relative), { recursive: true, mode })
  }
  for (const [relative, file] of tree.files) {
    const target = path.join(destination, relative)
    await fsp.copyFile(path.join(source, relative), target, fs.constants.COPYFILE_EXCL)
    // Timestamps only affect ordering; Windows refuses to set them on read-only files.
    await fsp.utimes(target, file.atime, file.mtime).catch(() => undefined)
    onBytes(file.size)
  }
}

/** Throws unless both listings hold the same files with the same sizes (and times, when asked). */
export function assertSameFiles(
  expected: ProfileTree,
  actual: ProfileTree,
  { times }: { times: boolean },
  message: string
): void {
  const differs = [...expected.files].find(([relative, file]) => {
    const other = actual.files.get(relative)
    return !other || other.size !== file.size || (times && other.mtime.getTime() !== file.mtime.getTime())
  })
  if (differs || expected.files.size !== actual.files.size) {
    throw new Error(
      `${message}${differs ? `: ${differs[0]}` : ` (${expected.files.size} files, then ${actual.files.size})`}`
    )
  }
}

export class NotEnoughSpaceError extends Error {
  constructor(
    readonly required: number,
    readonly available: number
  ) {
    super(`not enough free space: required ${required}, available ${available}`)
  }
}

/** Requirements on one volume add up. */
export async function assertFreeSpace(requirements: Array<{ target: string; bytes: number }>): Promise<void> {
  const volumes = new Map<number, { directory: string; bytes: number }>()
  for (const { target, bytes } of requirements) {
    const { path: directory } = resolveExistingAncestor(target)
    const device = (await fsp.stat(directory)).dev
    volumes.set(device, { directory, bytes: (volumes.get(device)?.bytes ?? 0) + bytes })
  }
  for (const { directory, bytes } of volumes.values()) {
    const stats = await fsp.statfs(directory)
    const available = stats.bsize * stats.bavail
    const required = Math.ceil(bytes * FREE_SPACE_SAFETY_FACTOR)
    if (available < required) throw new NotEnoughSpaceError(required, available)
  }
}
