import { createHash } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { setupTestDatabase } from '@test-helpers/db'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PENDING_COPY_MARKER, PROFILE_RECORD_FILE, resolveDataProfile } from '@main/core/paths/dataProfile'
import type { RelocationProgress } from '@shared/types/userDataRelocation'

const { database, electron, profileState, relaunchMock, windowState } = vi.hoisted(() => ({
  database: { file: '/x/Data/cherrystudio.sqlite' },
  electron: {
    temp: '',
    locked: true,
    exit: vi.fn(),
    showMessageBox: vi.fn()
  },
  profileState: new Map<'current', unknown>(),
  relaunchMock: vi.fn(),
  windowState: { progress: new Array<RelocationProgress>(), onRestart: undefined as undefined | (() => unknown) }
}))

vi.mock('electron', () => ({
  app: {
    getVersion: () => '0.4.2',
    getLocale: () => 'ru-RU',
    getPath: (key: string) => (key === 'temp' ? electron.temp : '/opt/era/era-agent'),
    setPath: vi.fn(),
    whenReady: () => Promise.resolve(),
    requestSingleInstanceLock: () => electron.locked,
    releaseSingleInstanceLock: vi.fn()
  },
  dialog: { showMessageBox: electron.showMessageBox }
}))
vi.mock('@application', () => ({
  application: {
    getPath: (key: string) => (key === 'app.database.file' ? database.file : '/x/data-reset.pending.json'),
    relaunch: relaunchMock,
    forceExit: electron.exit
  }
}))
vi.mock('@main/core/paths/constants', () => ({
  get DATA_PROFILE() {
    return profileState.get('current')
  }
}))
vi.mock('@main/i18n', () => ({ resolveStartupLanguage: () => 'ru-RU', t: (key: string) => key }))
vi.mock('node:timers/promises', () => ({ setTimeout: () => Promise.resolve() }))
vi.mock('../window', () => ({
  openUserDataRelocationWindow: (options: { onRestart: () => unknown }) => {
    windowState.onRestart = options.onRestart
    return {
      waitForReady: () => Promise.resolve(),
      updateProgress: (progress: RelocationProgress) => windowState.progress.push(progress),
      hasWindow: () => true,
      isUnavailable: () => false,
      close: vi.fn()
    }
  }
}))

const { claimSourceProfile, migrateProfile, repointStoredPaths, runOwnProfileMigration } =
  await import('../ownProfileMigration')

type Profile = Parameters<typeof migrateProfile>[0]

const EXECUTABLE = '/opt/era/era-agent'
const dbh = setupTestDatabase()

let root: string
let profile: Profile

const write = (file: string, content: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}
const read = (...segments: string[]) => fs.readFileSync(path.join(...segments), 'utf8')
const exists = (...segments: string[]) => fs.existsSync(path.join(...segments))

/** Every file under a folder with a hash of its content. */
function snapshot(directory: string): Record<string, string> {
  return Object.fromEntries(
    (fs.readdirSync(directory, { recursive: true }) as string[])
      .filter((entry) => fs.statSync(path.join(directory, entry)).isFile())
      .sort()
      .map((entry) => [
        entry,
        createHash('sha256')
          .update(fs.readFileSync(path.join(directory, entry)))
          .digest('hex')
      ])
  )
}

const run = (publish = vi.fn()) => migrateProfile(profile, publish)

const expectNothingCreated = () => {
  for (const folder of [profile.target.userData, profile.target.home]) {
    expect(exists(folder)).toBe(false)
    expect(exists(`${folder}.migrating`)).toBe(false)
  }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-migration-'))
  const source = { userData: path.join(root, 'CherryStudio'), home: path.join(root, '.cherrystudio') }
  profile = {
    kind: 'migrate',
    source,
    target: { userData: path.join(root, 'EraAgent'), home: path.join(root, '.era-agent') },
    copyUserData: true
  }
  write(path.join(source.userData, 'Local State'), '{"os_crypt":{"encrypted_key":"invented"}}')
  write(path.join(source.userData, 'Credentials', 'enterprise', 'dialogist-credentials.json'), '{"version":1}')
  write(path.join(source.userData, 'Data', 'Files', 'note.txt'), 'invented file')
  write(path.join(source.userData, 'Cache', 'chunk'), 'rebuildable')
  write(path.join(source.userData, 'lockfile'), '')
  write(path.join(source.home, 'config', 'mcp', 'oauth', 'tokens.json'), '{"token":"invented"}')
  write(path.join(source.home, 'cache', 'uv', 'wheel'), 'rebuildable')

  dbh.sqlite
    .prepare(`INSERT INTO preference (scope, key, value, created_at, updated_at) VALUES ('default', ?, ?, 0, 0)`)
    .run('feature.notes.path', JSON.stringify(path.join(source.userData, 'Data', 'Notes')))
  dbh.sqlite.prepare('VACUUM INTO ?').run(path.join(source.userData, 'Data', 'cherrystudio.sqlite'))

  electron.temp = root
  electron.locked = true
  windowState.progress = []
  windowState.onRestart = undefined
  electron.exit.mockReset()
  electron.showMessageBox.mockReset()
  relaunchMock.mockReset()
  profileState.set('current', profile)
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(root, { recursive: true, force: true })
})

describe('migrateProfile', () => {
  it('copies the data, repoints stored paths and leaves the previous folders untouched', async () => {
    const before = [snapshot(profile.source.userData), snapshot(profile.source.home)]

    await run()

    const { userData, home } = profile.target
    expect([snapshot(profile.source.userData), snapshot(profile.source.home)]).toEqual(before)
    expect(read(userData, 'Local State')).toContain('invented')
    expect(read(userData, 'Data', 'Files', 'note.txt')).toBe('invented file')
    expect(exists(userData, 'Credentials', 'enterprise', 'dialogist-credentials.json')).toBe(true)
    expect(read(home, 'config', 'mcp', 'oauth', 'tokens.json')).toContain('invented')
    expect([exists(userData, 'Cache'), exists(userData, 'lockfile'), exists(home, 'cache')]).toEqual([
      false,
      false,
      false
    ])
    expect(JSON.parse(read(home, PROFILE_RECORD_FILE))).toMatchObject({ origin: 'migrated', from: profile.source })
    expect(exists(userData, PENDING_COPY_MARKER)).toBe(false)
    expect([exists(`${userData}.migrating`), exists(`${home}.migrating`)]).toEqual([false, false])

    const copy = new Database(path.join(userData, 'Data', 'cherrystudio.sqlite'), { readonly: true })
    const stored = copy.prepare("SELECT value FROM preference WHERE key = 'feature.notes.path'").pluck().get()
    copy.close()
    expect(JSON.parse(stored as string)).toBe(path.join(userData, 'Data', 'Notes'))
  })

  it('keeps a user-chosen data folder where it is and moves the home folder with the choice', async () => {
    const chosen = profile.source.userData
    profile = { ...profile, copyUserData: false }
    const mapping = { 'app.user_data_path': { [EXECUTABLE]: chosen } }
    write(path.join(profile.source.home, 'boot-config.json'), JSON.stringify(mapping))

    await run()

    expect(exists(profile.target.userData)).toBe(false)
    expect(JSON.parse(read(profile.target.home, 'boot-config.json'))).toEqual(mapping)
  })

  it('forgets a saved choice of the shared folder, which would lead straight back', async () => {
    write(
      path.join(profile.source.home, 'boot-config.json'),
      JSON.stringify({ 'app.user_data_path': { [EXECUTABLE]: profile.source.userData, '/other': '/kept' } })
    )

    await run()

    expect(JSON.parse(read(profile.target.home, 'boot-config.json'))['app.user_data_path']).toEqual({
      '/other': '/kept'
    })
  })

  it('creates nothing when the disk is too small', async () => {
    vi.spyOn(fsp, 'statfs').mockResolvedValue({ bsize: 1, bavail: 10 } as never)

    await expect(run()).rejects.toThrow('not enough free space')

    expectNothingCreated()
  })

  const damaged = Buffer.concat([Buffer.from('SQLite format 3\u0000'), Buffer.alloc(200, 7)])

  it('removes its copy when the database is damaged', async () => {
    fs.writeFileSync(path.join(profile.source.userData, 'Data', 'cherrystudio.sqlite'), damaged)

    await expect(run()).rejects.toThrow()

    expectNothingCreated()
  })

  it('moves a damaged database file of the user as it is', async () => {
    fs.writeFileSync(path.join(profile.source.userData, 'Data', 'Files', 'report.db'), damaged)

    await run()

    expect(fs.readFileSync(path.join(profile.target.userData, 'Data', 'Files', 'report.db'))).toEqual(damaged)
  })

  it('gives up when another program writes into the data during the copy', async () => {
    const publish = vi.fn((stage: string) => {
      if (stage === 'copying') fs.appendFileSync(path.join(profile.source.userData, 'Local State'), 'x')
    })

    await expect(run(publish)).rejects.toThrow('changed while it was being copied')

    expectNothingCreated()
  })

  it('starts an interrupted move over, discarding what it left behind', async () => {
    const stage = `${profile.target.userData}.migrating`
    write(
      path.join(stage, 'owner.json'),
      JSON.stringify({ kind: 'era-profile-migration', pid: 1, appVersion: '0.4.2', interrupted: 0 })
    )
    write(path.join(stage, 'payload', 'half-copied'), 'x')
    write(path.join(profile.target.userData, PENDING_COPY_MARKER), '')
    write(path.join(profile.target.userData, 'stale'), 'x')

    await run()

    expect([exists(profile.target.userData, 'stale'), exists(profile.target.userData, 'half-copied')]).toEqual([
      false,
      false
    ])
    expect(exists(profile.target.userData, 'Data', 'Files', 'note.txt')).toBe(true)
    expect(exists(stage)).toBe(false)
  })

  it('stops retrying a move that keeps dying, and says so every time', async () => {
    const stage = `${profile.target.userData}.migrating`
    write(
      path.join(stage, 'owner.json'),
      JSON.stringify({ kind: 'era-profile-migration', pid: 1, appVersion: '0.4.2', interrupted: 2 })
    )
    write(path.join(stage, 'payload', 'half-copied'), 'x')

    await expect(run()).rejects.toThrow('interrupted')
    await expect(run()).rejects.toThrow('interrupted')

    expect(exists(stage, 'payload')).toBe(false)
    expect(exists(profile.target.userData)).toBe(false)
  })

  const busy = () => Object.assign(new Error('EPERM: held by a scanner'), { code: 'EPERM' })

  /** Renaming the home copy into place fails `times` times, as when a scanner holds its fresh files. */
  const holdHomeCopy = (times: number, whileHeld: () => void = () => undefined) => {
    const rename = fsp.rename.bind(fsp)
    let left = times
    vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
      if (to !== profile.target.home || left-- <= 0) return rename(from, to)
      whileHeld()
      throw busy()
    })
  }

  it('waits out a virus scanner holding the copy', async () => {
    holdHomeCopy(8)

    await run()

    expect(exists(profile.target.home, PROFILE_RECORD_FILE)).toBe(true)
  })

  // Entries of a read-only folder cannot be removed, like files another process holds on Windows.
  const hold = (directory: string) => fs.chmodSync(directory, 0o500)
  const release = (directory: string) => fs.chmodSync(directory, 0o700)
  const nextLaunch = () =>
    resolveDataProfile({ shared: profile.source, own: profile.target, executable: EXECUTABLE, keepShared: true })

  it('never takes a copy it could not remove for the profile, and moves again once it can', async () => {
    const held = path.join(profile.target.userData, 'Data')
    holdHomeCopy(Infinity, () => hold(held))

    await expect(run()).rejects.toThrow('EPERM')
    expect(nextLaunch()).toEqual({ kind: 'shared' })

    release(held)
    vi.restoreAllMocks()
    await run()
    expect(read(profile.target.userData, 'Data', 'Files', 'note.txt')).toBe('invented file')
  })

  it('moves again after a partial copy that could only be removed in part', async () => {
    const held = path.join(`${profile.target.home}.migrating`, 'payload', 'config')
    holdHomeCopy(Infinity, () => hold(held))
    await expect(run()).rejects.toThrow('EPERM')

    release(held)
    vi.restoreAllMocks()
    await run()

    expect(exists(profile.target.home, PROFILE_RECORD_FILE)).toBe(true)
  })

  it.each([
    ['empty', undefined],
    ['holding half an owner file', '{"kind":']
  ])('moves despite a work folder left %s by a launch that died', async (_name, owner) => {
    fs.mkdirSync(`${profile.target.home}.migrating`)
    if (owner) write(path.join(`${profile.target.home}.migrating`, 'owner.json'), owner)

    await run()

    expect(exists(profile.target.home, PROFILE_RECORD_FILE)).toBe(true)
  })

  it('forgets the copy marker of a committed profile, so losing its record cannot remove the data', async () => {
    await run()
    write(path.join(profile.target.userData, PENDING_COPY_MARKER), '')
    profileState.set('current', { kind: 'own', ...profile.target })

    await runOwnProfileMigration()

    expect(exists(profile.target.userData, PENDING_COPY_MARKER)).toBe(false)
  })

  it('never removes a folder it did not create', async () => {
    write(path.join(`${profile.target.home}.migrating`, 'someone-else'), 'x')
    await expect(run()).rejects.toThrow('unexpected folder')
    expect(exists(`${profile.target.home}.migrating`, 'someone-else')).toBe(true)

    fs.rmSync(`${profile.target.home}.migrating`, { recursive: true })
    write(path.join(profile.target.userData, 'someone-else'), 'x')
    await expect(run()).rejects.toThrow('not empty')
    expect(read(profile.target.userData, 'someone-else')).toBe('x')
  })
})

describe('portable, whose data folder stays where it is', () => {
  const stored = () => {
    const db = new Database(database.file, { readonly: true })
    const value = db.prepare("SELECT value FROM preference WHERE key = 'feature.notes.path'").pluck().get()
    db.close()
    return JSON.parse(value as string) as string
  }
  const relaunched = () =>
    profileState.set('current', { kind: 'own', userData: profile.source.userData, home: profile.target.home })

  beforeEach(() => {
    const data = profile.source.userData
    profile = {
      ...profile,
      target: { userData: data, home: path.join(root, 'era-agent-home') },
      copyUserData: false,
      portable: true
    }
    profileState.set('current', profile)
    database.file = path.join(data, 'Data', 'cherrystudio.sqlite')
    const db = new Database(database.file)
    db.prepare("UPDATE preference SET value = ? WHERE key = 'feature.notes.path'").run(
      JSON.stringify(path.join(profile.source.home, 'mcp', 'invented'))
    )
    db.close()
  })

  it('copies only the home folder, then points the data at it on the next launch', async () => {
    const before = [snapshot(profile.source.userData), snapshot(profile.source.home)]

    await run()

    expect([snapshot(profile.source.userData), snapshot(profile.source.home)]).toEqual(before)
    expect(read(profile.target.home, 'config', 'mcp', 'oauth', 'tokens.json')).toContain('invented')

    relaunched()
    repointStoredPaths()

    expect(stored()).toBe(path.join(profile.target.home, 'mcp', 'invented'))
    expect(JSON.parse(read(profile.target.home, PROFILE_RECORD_FILE))).not.toHaveProperty('repointFrom')
  })

  it('leaves the data usable and tries again when it cannot be rewritten', async () => {
    await run()
    relaunched()
    const intact = fs.readFileSync(database.file)
    fs.writeFileSync(database.file, Buffer.concat([intact.subarray(0, 100), Buffer.alloc(4096, 7)]))

    expect(() => repointStoredPaths()).not.toThrow()
    expect(JSON.parse(read(profile.target.home, PROFILE_RECORD_FILE))).toHaveProperty('repointFrom')

    fs.writeFileSync(database.file, intact)
    repointStoredPaths()
    expect(stored()).toBe(path.join(profile.target.home, 'mcp', 'invented'))
  })

  it('never removes the data folder, even one carrying a leftover copy marker', async () => {
    write(path.join(profile.source.userData, PENDING_COPY_MARKER), '')

    await run()

    expect(exists(profile.source.userData, 'Data', 'Files', 'note.txt')).toBe(true)
  })

  it('asks to close another window of itself, not Cherry Studio', async () => {
    electron.locked = false
    electron.showMessageBox.mockResolvedValue({ response: 1 })

    claimSourceProfile()
    await runOwnProfileMigration()

    expect(electron.showMessageBox.mock.calls[0][0]).toMatchObject({
      message: 'dialog.profile_migration.busy_portable_title'
    })
    expect(exists(profile.target.home)).toBe(false)
  })
})

describe('runOwnProfileMigration', () => {
  const start = async () => {
    claimSourceProfile()
    return runOwnProfileMigration()
  }
  const relaunchArgs = () => relaunchMock.mock.calls.map(([options]) => options.args as string[])

  it('does nothing outside a migration launch', async () => {
    profileState.set('current', { kind: 'shared' })
    await expect(runOwnProfileMigration()).resolves.toBe('skipped')
  })

  it('copies nothing while another program holds the data, and offers to retry', async () => {
    electron.locked = false
    electron.showMessageBox.mockResolvedValue({ response: 0 })

    await expect(start()).resolves.toBe('handled')

    expect(electron.showMessageBox.mock.calls[0][0]).toMatchObject({
      message: 'dialog.profile_migration.busy_title'
    })
    expect(relaunchArgs()).toHaveLength(1)
    expect(relaunchArgs()[0]).not.toContain('--keep-shared-profile')
    expectNothingCreated()
  })

  it('only quits when the user gives up on a busy folder', async () => {
    electron.locked = false
    electron.showMessageBox.mockResolvedValue({ response: 1 })

    await start()

    expect(electron.exit).toHaveBeenCalledWith(0)
    expect(relaunchMock).not.toHaveBeenCalled()
  })

  it('relaunches into the new folders after a successful move', async () => {
    await start()

    expect(exists(profile.target.home, PROFILE_RECORD_FILE)).toBe(true)
    expect(relaunchArgs()[0]).not.toContain('--keep-shared-profile')
  })

  it('shows why the move failed and continues on the previous folders', async () => {
    vi.spyOn(fsp, 'statfs').mockResolvedValue({ bsize: 1, bavail: 10 } as never)

    await start()

    expect(windowState.progress.at(-1)).toMatchObject({
      stage: 'failed',
      error: 'dialog.profile_migration.no_space'
    })
    expect(relaunchMock).not.toHaveBeenCalled()

    windowState.onRestart!()
    expect(relaunchArgs()[0]).toContain('--keep-shared-profile')
    expectNothingCreated()
  })
})
