// Which data folders this launch uses. Read by constants.ts before BootConfig and the logger exist,
// so only node built-ins, electron and dependency-free modules may be imported here.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { app } from 'electron'

import { getActiveBrand } from '@shared/utils/brand'

import { isLinux, isMac, isPortable, isWin } from '../platform'

/** The home folder shared with Cherry Studio, which every release up to 0.4.1 used. */
export const SHARED_HOME_DIRNAME = '.cherrystudio'
/** Written into the own home when the profile is committed; its presence ends any further migration. */
export const PROFILE_RECORD_FILE = 'profile.json'
/** Present in a copied userData until the whole migration is committed. */
export const PENDING_COPY_MARKER = '.profile-migration-pending'
/** Relaunch argument: the migration failed, run this launch on the shared folders. */
export const KEEP_SHARED_PROFILE_SWITCH = '--keep-shared-profile'

export interface ProfileFolders {
  userData: string
  home: string
}

export type DataProfile =
  /** Cherry, portable and dev builds, or a launch that stays on the previous folders. */
  | { kind: 'shared' }
  | { kind: 'own'; userData: string; home: string }
  /** `source.userData` is the folder in use now; `copyUserData` is false for a user-chosen one. */
  | { kind: 'migrate'; source: ProfileFolders; target: ProfileFolders; copyUserData: boolean }

export function getNormalizedExecutablePath(): string {
  if (isLinux && process.env.APPIMAGE) {
    return path.join(path.dirname(process.env.APPIMAGE), 'cherry-studio.appimage')
  }
  if (isWin && isPortable) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR || '', 'cherry-studio-portable.exe')
  }
  return app.getPath('exe')
}

/** True for an installed build of a brand that keeps its own folders. */
export function hasOwnDataDirs(): boolean {
  return app.isPackaged && !isPortable && getActiveBrand().ownDataDirs !== null
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function isUsableDirectory(directory: string): boolean {
  try {
    if (!fs.statSync(directory).isDirectory()) return false
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

function sameLocation(a: string, b: string): boolean {
  const normalize = (value: string) => (isWin || isMac ? path.resolve(value).toLowerCase() : path.resolve(value))
  return normalize(a) === normalize(b)
}

/**
 * Whether installed Era has run on this folder. Cherry Studio and Era share one database name,
 * so only traces Cherry never writes count: a 0.x install in the version log, or Dialogist ID.
 */
export function hasEraData(userData: string): boolean {
  if (fs.existsSync(path.join(userData, 'Credentials', 'enterprise', 'dialogist-credentials.json'))) return true
  const versionLog = readText(path.join(userData, 'version.log'))
  return /^0\.\d+\.\d+[^|\n]*\|[a-z]+\|[a-z]+\|packaged\|install\|/m.test(versionLog ?? '')
}

export function resolveDataProfile(input: {
  shared: ProfileFolders
  own: ProfileFolders
  executable: string
  keepShared: boolean
}): DataProfile {
  const { shared, own, executable, keepShared } = input
  const ownProfile: DataProfile = { kind: 'own', ...own }

  if (fs.existsSync(path.join(own.home, PROFILE_RECORD_FILE))) return ownProfile
  const interrupted = fs.existsSync(path.join(own.userData, PENDING_COPY_MARKER))
  // Never copy over a database the own folder already holds.
  if (!interrupted && fs.existsSync(path.join(own.userData, 'Data', 'cherrystudio.sqlite'))) return ownProfile

  let bootConfig: Record<string, unknown> = {}
  const raw = readText(path.join(shared.home, 'boot-config.json'))
  if (raw !== null) {
    try {
      bootConfig = JSON.parse(raw) ?? {}
    } catch {
      // Without it a chosen folder is unknown, so Era data stays where it is until the file is repaired.
      return hasEraData(shared.userData) ? { kind: 'shared' } : ownProfile
    }
  }
  const mapping = bootConfig['app.user_data_path'] as Record<string, unknown> | null | undefined
  const mapped = mapping?.[executable]
  const custom = typeof mapped === 'string' && !sameLocation(mapped, shared.userData) ? mapped : null
  // E.g. an unplugged drive: change nothing until the folder is back.
  if (custom && !isUsableDirectory(custom)) return { kind: 'shared' }
  // Checked before anything Cherry Studio may have written: a clean install never stays shared.
  if (!custom && !hasEraData(shared.userData)) return ownProfile
  // A move the user asked for finishes first, on the folders it was recorded for.
  if (keepShared || bootConfig['temp.user_data_relocation']) return { kind: 'shared' }

  return {
    kind: 'migrate',
    source: { userData: custom ?? shared.userData, home: shared.home },
    target: own,
    copyUserData: !custom
  }
}

/** Must run before anything changes Electron's userData path. */
export function readDataProfile(): DataProfile {
  const dirs = getActiveBrand().ownDataDirs
  // An explicit --user-data-dir is the user's own choice of folder.
  if (!dirs || !hasOwnDataDirs() || process.argv.some((arg) => arg.startsWith('--user-data-dir'))) {
    return { kind: 'shared' }
  }
  return resolveDataProfile({
    shared: { userData: app.getPath('userData'), home: path.join(os.homedir(), SHARED_HOME_DIRNAME) },
    own: { userData: path.join(app.getPath('appData'), dirs.userData), home: path.join(os.homedir(), dirs.home) },
    executable: getNormalizedExecutablePath(),
    keepShared: process.argv.includes(KEEP_SHARED_PROFILE_SWITCH)
  })
}

export function writeProfileRecord(home: string, record: { origin: 'fresh' | 'migrated'; from?: ProfileFolders }) {
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(
    path.join(home, PROFILE_RECORD_FILE),
    JSON.stringify({ version: 1, at: new Date().toISOString(), ...record }, null, 2)
  )
}
