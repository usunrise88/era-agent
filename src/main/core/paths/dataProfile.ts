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
  /** Cherry and dev builds, or a launch that stays on the previous folders. */
  | { kind: 'shared' }
  | { kind: 'own'; userData: string; home: string }
  /**
   * `source.userData` is the folder in use now; `copyUserData` is false for a user-chosen one and for portable,
   * whose stored paths therefore follow the home folder after the copy.
   */
  | { kind: 'migrate'; source: ProfileFolders; target: ProfileFolders; copyUserData: boolean; portable?: true }

export function getNormalizedExecutablePath(): string {
  if (isLinux && process.env.APPIMAGE) {
    // This keys the chosen data folder, so a brand beside Cherry Studio's AppImage needs a name of its own.
    const { ownDataDirs, protocolScheme } = getActiveBrand()
    return path.join(path.dirname(process.env.APPIMAGE), `${ownDataDirs ? protocolScheme : 'cherry-studio'}.appimage`)
  }
  if (isWin && isPortable) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR || '', 'cherry-studio-portable.exe')
  }
  return app.getPath('exe')
}

/** Names this build keeps to itself, shared with neither Cherry Studio nor the brand's other build. */
export function getOwnIdentity(): { appId: string; tempDirName: string } | null {
  const { appId, ownDataDirs } = getActiveBrand()
  if (!app.isPackaged || !ownDataDirs) return null
  return isPortable
    ? { appId: `${appId}.portable`, tempDirName: `${ownDataDirs.userData}Portable` }
    : { appId, tempDirName: ownDataDirs.userData }
}

/** Portable keeps its logs beside its data, off the folder Cherry Studio logs into. */
export function getPortableLogsDir(): string | null {
  const directory = process.env.PORTABLE_EXECUTABLE_DIR
  return isPortable && directory && getOwnIdentity() ? path.join(directory, 'data', 'logs') : null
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
 * Whether Era has run on this folder. Cherry Studio and Era share one database name, so only traces
 * Cherry never writes count: a 0.x run of this build type in the version log, or Dialogist ID.
 */
export function hasEraData(userData: string, build: 'install' | 'portable' = 'install'): boolean {
  if (fs.existsSync(path.join(userData, 'Credentials', 'enterprise', 'dialogist-credentials.json'))) return true
  const versionLog = readText(path.join(userData, 'version.log')) ?? ''
  const modes = build === 'portable' ? '(?:install|portable)' : 'install'
  return new RegExp(`^0\\.\\d+\\.\\d+[^|\n]*\\|[a-z]+\\|[a-z]+\\|packaged\\|${modes}\\|`, 'm').test(versionLog)
}

export function resolveDataProfile(input: {
  shared: ProfileFolders
  own: ProfileFolders
  executable: string
  keepShared: boolean
  /** A portable build keeps `data`: `own.userData` is `shared.userData`. */
  portable?: boolean
}): DataProfile {
  const { shared, own, executable, keepShared, portable = false } = input
  const build = portable ? 'portable' : 'install'
  const ownProfile: DataProfile = { kind: 'own', ...own }

  if (fs.existsSync(path.join(own.home, PROFILE_RECORD_FILE))) return ownProfile
  const interrupted = fs.existsSync(path.join(own.userData, PENDING_COPY_MARKER))
  // Never copy over a database the own folder already holds.
  const ownDatabase = path.join(own.userData, 'Data', 'cherrystudio.sqlite')
  if (!portable && !interrupted && fs.existsSync(ownDatabase)) return ownProfile

  let bootConfig: Record<string, unknown> = {}
  const raw = readText(path.join(shared.home, 'boot-config.json'))
  if (raw !== null) {
    try {
      bootConfig = JSON.parse(raw) ?? {}
    } catch {
      // Without it a chosen folder is unknown, so Era data stays where it is until the file is repaired.
      return hasEraData(shared.userData, build) ? { kind: 'shared' } : ownProfile
    }
  }
  const mapping = bootConfig['app.user_data_path'] as Record<string, unknown> | null | undefined
  const mapped = mapping?.[executable]
  const custom = typeof mapped === 'string' && !sameLocation(mapped, shared.userData) ? mapped : null
  // E.g. an unplugged drive: change nothing until the folder is back.
  if (custom && !isUsableDirectory(custom)) return { kind: 'shared' }
  // Checked before anything Cherry Studio may have written: a clean install never stays shared. A chosen folder
  // is keyed by executable, but portable's key is its directory, which a Cherry Studio beside it would share.
  const holdsEraData = portable ? hasEraData(custom ?? shared.userData, build) : !!custom || hasEraData(shared.userData)
  if (!holdsEraData) return ownProfile
  // A move the user asked for finishes first, on the folders it was recorded for.
  if (keepShared || bootConfig['temp.user_data_relocation']) return { kind: 'shared' }

  return {
    kind: 'migrate',
    source: { userData: custom ?? shared.userData, home: shared.home },
    target: own,
    copyUserData: !portable && !custom,
    ...(portable ? { portable } : {})
  }
}

/** Must run before anything changes Electron's userData path. */
export function readDataProfile(): DataProfile {
  const dirs = getActiveBrand().ownDataDirs
  // An explicit --user-data-dir is the user's own choice of folder.
  if (!dirs || !app.isPackaged || process.argv.some((arg) => arg.startsWith('--user-data-dir'))) {
    return { kind: 'shared' }
  }
  const portableDir = isPortable ? process.env.PORTABLE_EXECUTABLE_DIR : undefined
  if (isPortable && !portableDir) return { kind: 'shared' }
  const sharedHome = path.join(os.homedir(), SHARED_HOME_DIRNAME)
  const portableData = portableDir && path.join(portableDir, 'data')
  return resolveDataProfile({
    shared: { userData: portableData || app.getPath('userData'), home: sharedHome },
    own: portableDir
      ? { userData: path.join(portableDir, 'data'), home: path.join(portableDir, dirs.portableHome) }
      : { userData: path.join(app.getPath('appData'), dirs.userData), home: path.join(os.homedir(), dirs.home) },
    executable: getNormalizedExecutablePath(),
    keepShared: process.argv.includes(KEEP_SHARED_PROFILE_SWITCH),
    portable: !!portableDir
  })
}

export interface ProfileRecord {
  origin: 'fresh' | 'migrated'
  from?: ProfileFolders
  /** The home folder that paths stored in the data still name. */
  repointFrom?: string
}

export function readProfileRecord(home: string): ProfileRecord | null {
  try {
    return JSON.parse(readText(path.join(home, PROFILE_RECORD_FILE)) ?? 'null')
  } catch {
    return null
  }
}

export function writeProfileRecord(home: string, record: ProfileRecord) {
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(
    path.join(home, PROFILE_RECORD_FILE),
    JSON.stringify({ version: 1, at: new Date().toISOString(), ...record }, null, 2)
  )
}
