// The one-time copy of an Era profile out of the folders it shared with Cherry Studio.
// A dedicated preboot launch like relocation; the previous folders are never changed. See README.md.

import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { app, dialog } from 'electron'
import * as z from 'zod'

import { application } from '@application'
import { loggerService } from '@logger'
import { DATA_PROFILE } from '@main/core/paths/constants'
import {
  type DataProfile,
  getNormalizedExecutablePath,
  KEEP_SHARED_PROFILE_SWITCH,
  PENDING_COPY_MARKER,
  PROFILE_RECORD_FILE,
  readProfileRecord,
  writeProfileRecord
} from '@main/core/paths/dataProfile'
import { resolveStartupLanguage, t } from '@main/i18n'
import type { RelocationProgress, RelocationScreen, RelocationStage } from '@shared/types/userDataRelocation'
import { getActiveBrand } from '@shared/utils/brand'

import {
  assertFreeSpace,
  assertSameFiles,
  copyTree,
  listTree,
  NotEnoughSpaceError,
  type ProfileTree
} from './profileCopy'
import { assertDatabasesIntact, rewriteDatabasePaths } from './profileDatabases'
import { isErrno, normalizeForCompare, pathEntryExists } from './validation'
import { openUserDataRelocationWindow } from './window'

const logger = loggerService.withContext('OwnProfileMigration')

type MigrationProfile = Extract<DataProfile, { kind: 'migrate' }>
type Publish = (stage: RelocationStage, bytesCopied?: number, bytesTotal?: number, error?: string) => void

const STAGE_SUFFIX = '.migrating'
const STAGE_PAYLOAD = 'payload'
const STAGE_OWNER = 'owner.json'
// A launch that dies mid-copy every time must not keep the app from starting.
const MAX_INTERRUPTED_ATTEMPTS = 3
// Windows virus scanners hold freshly written folders, and the copy carries executables: about 20 s in all.
const RENAME_ATTEMPTS = 10
const RM_OPTIONS = { recursive: true, force: true, maxRetries: 3, retryDelay: 100 } as const

// Chromium rebuilds these; everything else is copied.
const CHROMIUM_CACHES = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GrShaderCache',
  'GraphiteDawnCache',
  'ShaderCache'
]

const ownerSchema = z.object({
  kind: z.literal('era-profile-migration'),
  pid: z.number(),
  appVersion: z.string(),
  interrupted: z.number()
})

class InterruptedError extends Error {
  constructor() {
    super('the move was interrupted several times in a row')
  }
}

let sourceClaimed = false

/**
 * Takes the single-instance lock of the folder being copied, so neither Cherry Studio nor an
 * older Era can open it meanwhile, then moves Chromium's own writes away from it.
 * Must run in place of requireSingleInstance(), before the app is ready.
 */
export function claimSourceProfile(): void {
  sourceClaimed = app.requestSingleInstanceLock()
  const scratch = fs.mkdtempSync(path.join(app.getPath('temp'), 'era-profile-migration-'))
  app.setPath('userData', scratch)
  app.setPath('sessionData', scratch)
}

export async function runOwnProfileMigration(): Promise<'handled' | 'skipped'> {
  const profile = DATA_PROFILE
  if (profile.kind === 'own') forgetCommittedCopyMarker(profile.userData, profile.home)
  if (profile.kind !== 'migrate') return 'skipped'

  await app.whenReady()
  const language = resolveStartupLanguage(null, app.getLocale())

  if (!sourceClaimed) {
    // A second launch of this app while the first one is still copying.
    if (stagePaths(profile).some(isStageOfRunningProcess)) {
      application.forceExit(0)
      return 'handled'
    }
    // Portable's folder is locked only by another copy of itself.
    const busy = profile.portable
      ? {
          message: t('dialog.profile_migration.busy_portable_title', undefined, language),
          detail: t('dialog.profile_migration.busy_portable_detail', undefined, language)
        }
      : {
          message: t('dialog.profile_migration.busy_title', undefined, language),
          detail: t('dialog.profile_migration.busy_detail', undefined, language)
        }
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: getActiveBrand().name,
      ...busy,
      buttons: [
        t('dialog.profile_migration.retry', undefined, language),
        t('dialog.profile_migration.quit', undefined, language)
      ],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    if (response === 0) restart({ keepShared: false })
    else application.forceExit(0)
    return 'handled'
  }

  const screen: RelocationScreen = {
    title: t('dialog.profile_migration.title', undefined, language),
    preparing: t('dialog.profile_migration.preparing', undefined, language),
    copying: t('dialog.profile_migration.copying', undefined, language),
    committing: t('dialog.profile_migration.verifying', undefined, language),
    failedTitle: t('dialog.profile_migration.failed_title', undefined, language),
    failedDescription: t('dialog.profile_migration.failed_description', undefined, language),
    continueLabel: t('dialog.profile_migration.continue', undefined, language),
    from: t('dialog.profile_migration.from', undefined, language),
    to: t('dialog.profile_migration.to', undefined, language)
  }
  let progress: RelocationProgress | null = null
  const window = openUserDataRelocationWindow({
    getProgress: () => progress,
    onRestart: () => {
      restart({ keepShared: true })
      return true
    },
    height: 480
  })
  const publish: Publish = (stage, bytesCopied = 0, bytesTotal = 0, error) => {
    progress = {
      stage,
      from: profile.source[profile.copyUserData ? 'userData' : 'home'],
      to: profile.target[profile.copyUserData ? 'userData' : 'home'],
      bytesCopied,
      bytesTotal,
      screen,
      ...(error ? { error } : {})
    }
    window.updateProgress(progress)
  }
  // Published before the page loads, so it never falls back to the relocation's own texts.
  publish('preparing')
  await window.waitForReady()

  try {
    await migrateProfile(profile, publish)
    logger.info('Own data folder is ready; relaunching into it', { target: profile.target })
    restart({ keepShared: false })
  } catch (error) {
    logger.error('Could not move the data; the previous folders stay in use', error as Error)
    const gigabytes = new Intl.NumberFormat(language, { style: 'unit', unit: 'gigabyte', maximumFractionDigits: 1 })
    const size = (bytes: number) => gigabytes.format(bytes / 1024 ** 3)
    const reason =
      error instanceof NotEnoughSpaceError
        ? t(
            'dialog.profile_migration.no_space',
            { required: size(error.required), available: size(error.available) },
            language
          )
        : error instanceof InterruptedError
          ? t('dialog.profile_migration.interrupted', undefined, language)
          : (error as Error).message
    publish('failed', 0, 0, reason)
    if (window.isUnavailable() || !window.hasWindow()) restart({ keepShared: true })
  }
  return 'handled'
}

function restart({ keepShared }: { keepShared: boolean }): void {
  const args = process.argv.slice(1).filter((arg) => arg !== KEEP_SHARED_PROFILE_SWITCH)
  if (keepShared) args.push(KEEP_SHARED_PROFILE_SWITCH)
  app.releaseSingleInstanceLock()
  application.relaunch({ args })
  application.forceExit(0)
}

/**
 * Copies into stage folders beside the targets, verifies, then renames into place. The rename of
 * the home folder, which carries the profile record, is the commit.
 */
export async function migrateProfile(profile: MigrationProfile, publish: Publish): Promise<void> {
  const { source, target, copyUserData } = profile
  const [homeStage, userDataStage] = stagePaths(profile)
  const interrupted = await discardPreviousAttempt(profile)

  for (const destination of copyUserData ? [target.userData, target.home] : [target.home]) {
    if (fs.existsSync(destination) && fs.readdirSync(destination).length > 0) {
      throw new Error(`the new data folder is not empty: ${destination}`)
    }
  }

  const skippedInUserData = new Set([
    'lockfile',
    path.basename(application.getPath('feature.data_reset.marker_file')),
    PENDING_COPY_MARKER,
    ...CHROMIUM_CACHES
  ])
  const folders = [
    ...(copyUserData
      ? [
          {
            source: source.userData,
            stage: userDataStage,
            target: target.userData,
            skip: (name: string) => name.startsWith('Singleton') || skippedInUserData.has(name)
          }
        ]
      : []),
    // `cache` holds downloads keyed by the old userData path.
    { source: source.home, stage: homeStage, target: target.home, skip: (name: string) => name === 'cache' }
  ]
  const trees: ProfileTree[] = []
  for (const folder of folders) trees.push(await listTree(folder.source, folder.skip))
  await assertFreeSpace(folders.map((folder, i) => ({ target: folder.target, bytes: trees[i].bytes })))

  try {
    const total = trees.reduce((sum, tree) => sum + tree.bytes, 0)
    let copied = 0
    let percent = -1
    for (const [i, folder] of folders.entries()) {
      await createStage(folder.stage, interrupted)
      await copyTree(folder.source, path.join(folder.stage, STAGE_PAYLOAD), trees[i], (bytes) => {
        copied += bytes
        const next = total > 0 ? Math.floor((copied / total) * 100) : 100
        if (next === percent) return
        percent = next
        publish('copying', copied, total)
      })
    }

    publish('committing')
    for (const [i, folder] of folders.entries()) {
      const unchanged = await listTree(folder.source, folder.skip)
      assertSameFiles(trees[i], unchanged, { times: true }, 'the data changed while it was being copied')
      const written = await listTree(path.join(folder.stage, STAGE_PAYLOAD), () => false)
      assertSameFiles(trees[i], written, { times: false }, 'the copy is incomplete')
    }

    const homePayload = path.join(homeStage, STAGE_PAYLOAD)
    await fsp.mkdir(homePayload, { recursive: true })
    if (copyUserData) {
      const payload = path.join(userDataStage, STAGE_PAYLOAD)
      const database = path.join(payload, 'Data', path.basename(application.getPath('app.database.file')))
      if (fs.existsSync(database)) {
        const rows = rewriteDatabasePaths(database, [
          { from: source.userData, to: target.userData },
          { from: source.home, to: target.home }
        ])
        logger.info('Pointed stored paths at the new folders', { rows })
      }
      assertDatabasesIntact(
        [...trees[0].files.keys()]
          .filter((file) => file.startsWith(`Data${path.sep}`))
          .map((file) => path.join(payload, file))
          .filter((file) => fs.existsSync(file))
      )
      forgetSharedUserDataMapping(path.join(homePayload, 'boot-config.json'), source.userData)
      await fsp.writeFile(path.join(payload, PENDING_COPY_MARKER), '')
    }

    writeProfileRecord(homePayload, {
      origin: 'migrated',
      from: source,
      ...(profile.portable ? { repointFrom: source.home } : {})
    })
    if (copyUserData) await promote(path.join(userDataStage, STAGE_PAYLOAD), target.userData)
    await promote(homePayload, target.home)
  } catch (error) {
    await discardAttempt(profile).catch((cleanupError) =>
      logger.error('Could not remove the unfinished copy', cleanupError as Error)
    )
    throw error
  }

  // Committed: leftovers are harmless, so a failure to remove them is only logged.
  await Promise.all(
    [path.join(target.userData, PENDING_COPY_MARKER), homeStage, userDataStage].map((leftover) =>
      fsp.rm(leftover, { recursive: true, force: true })
    )
  ).catch((error) => logger.warn('Could not remove migration leftovers', error as Error))
}

/**
 * Portable's data stays in place, so its stored paths follow the home folder on the first launch after
 * the copy, before anything opens the database. Until that succeeds the previous paths keep working.
 */
export function repointStoredPaths(): void {
  const profile = DATA_PROFILE
  if (profile.kind !== 'own') return
  const record = readProfileRecord(profile.home)
  if (!record?.repointFrom) return
  try {
    const database = application.getPath('app.database.file')
    if (fs.existsSync(database)) {
      assertDatabasesIntact([database])
      const rows = rewriteDatabasePaths(database, [{ from: record.repointFrom, to: profile.home }])
      logger.info('Pointed stored paths at the new home folder', { rows })
    }
    writeProfileRecord(profile.home, { ...record, repointFrom: undefined })
  } catch (error) {
    logger.warn('Stored paths still name the previous home folder; trying again at the next start', error as Error)
  }
}

function stagePaths({ target }: MigrationProfile): [home: string, userData: string] {
  return [`${target.home}${STAGE_SUFFIX}`, `${target.userData}${STAGE_SUFFIX}`]
}

function readOwner(stage: string): z.infer<typeof ownerSchema> | null {
  try {
    return ownerSchema.parse(JSON.parse(fs.readFileSync(path.join(stage, STAGE_OWNER), 'utf8')))
  } catch (error) {
    if (isErrno(error, 'ENOENT') || error instanceof SyntaxError || error instanceof z.ZodError) return null
    throw error
  }
}

function isStageOfRunningProcess(stage: string): boolean {
  const owner = readOwner(stage)
  if (!owner || owner.pid === process.pid) return false
  try {
    process.kill(owner.pid, 0)
    return true
  } catch {
    return false
  }
}

async function createStage(stage: string, interrupted: number): Promise<void> {
  await fsp.mkdir(stage, { recursive: true })
  const owner: z.infer<typeof ownerSchema> = {
    kind: 'era-profile-migration',
    pid: process.pid,
    appVersion: app.getVersion(),
    interrupted
  }
  await fsp.writeFile(path.join(stage, STAGE_OWNER), JSON.stringify(owner))
}

/** Once committed the marker means nothing, but if the record were lost it would get the data removed. */
function forgetCommittedCopyMarker(userData: string, home: string): void {
  if (!fs.existsSync(path.join(home, PROFILE_RECORD_FILE))) return
  try {
    fs.rmSync(path.join(userData, PENDING_COPY_MARKER), { force: true })
  } catch (error) {
    logger.warn('Could not remove the copy marker', error as Error)
  }
}

/** A removal that stops halfway must leave the folder recognisable, so the marker goes last. */
async function removeMarkedFolder(directory: string, marker: string): Promise<void> {
  for (const name of await fsp.readdir(directory)) {
    if (name !== marker) await fsp.rm(path.join(directory, name), RM_OPTIONS)
  }
  await fsp.rm(directory, RM_OPTIONS)
}

/** Removes what an attempt that never committed left behind; only folders this code marked. */
async function discardAttempt(profile: MigrationProfile): Promise<void> {
  const { target } = profile
  for (const stage of stagePaths(profile)) {
    if (!pathEntryExists(stage)) continue
    // A launch can die between creating the folder and finishing its owner file.
    if (!readOwner(stage) && fs.readdirSync(stage).some((name) => name !== STAGE_OWNER)) {
      throw new Error(`unexpected folder in the way: ${stage}`)
    }
    await removeMarkedFolder(stage, STAGE_OWNER)
  }
  // Without a userData copy the target userData is the live data folder, never one to remove.
  if (
    profile.copyUserData &&
    !fs.existsSync(path.join(target.home, PROFILE_RECORD_FILE)) &&
    fs.existsSync(path.join(target.userData, PENDING_COPY_MARKER))
  ) {
    await removeMarkedFolder(target.userData, PENDING_COPY_MARKER)
  }
}

/** @returns how many attempts of this version in a row died before finishing */
async function discardPreviousAttempt(profile: MigrationProfile): Promise<number> {
  const interrupted = Math.max(
    0,
    ...stagePaths(profile).map((stage) => {
      const owner = readOwner(stage)
      return owner?.appVersion === app.getVersion() ? owner.interrupted + 1 : 0
    })
  )
  if (interrupted >= MAX_INTERRUPTED_ATTEMPTS) {
    // The owner files stay as the count; only the partial copies go.
    for (const stage of stagePaths(profile)) {
      await fsp.rm(path.join(stage, STAGE_PAYLOAD), { recursive: true, force: true })
    }
    throw new InterruptedError()
  }
  await discardAttempt(profile)
  return interrupted
}

/** A saved "use the shared folder" choice would send the new profile straight back to it. */
function forgetSharedUserDataMapping(bootConfigFile: string, sharedUserData: string): void {
  if (!fs.existsSync(bootConfigFile)) return
  const config = JSON.parse(fs.readFileSync(bootConfigFile, 'utf8'))
  const mapping = config['app.user_data_path']
  const executable = getNormalizedExecutablePath()
  const mapped = mapping?.[executable]
  if (typeof mapped !== 'string' || normalizeForCompare(mapped) !== normalizeForCompare(sharedUserData)) return
  delete mapping[executable]
  fs.writeFileSync(bootConfigFile, JSON.stringify(config, null, 2))
}

async function promote(payload: string, target: string): Promise<void> {
  // Non-recursive: only an empty folder can be replaced.
  if (pathEntryExists(target)) await fsp.rmdir(target)
  for (let attempt = 1; ; attempt++) {
    try {
      await fsp.rename(payload, target)
      return
    } catch (error) {
      if (attempt === RENAME_ATTEMPTS || !['EPERM', 'EACCES', 'EBUSY'].some((code) => isErrno(error, code))) throw error
      await sleep(attempt * 500)
    }
  }
}
