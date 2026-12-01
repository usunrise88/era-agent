import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { hasEraData, PENDING_COPY_MARKER, PROFILE_RECORD_FILE, resolveDataProfile } from '../dataProfile'

const EXECUTABLE = '/opt/era/era-agent'
const ERA_LINE = '0.4.1|win|prod|packaged|install|2026-01-02T00:00:00.000Z'
const CHERRY_LINES = [
  '1.7.0|win|prod|packaged|install|2026-01-01T00:00:00.000Z',
  '2.0.0-rc.1|win|prod|packaged|install|2026-01-03T00:00:00.000Z'
]

let root: string
let shared: { userData: string; home: string }
let own: { userData: string; home: string }

const write = (file: string, content = '') => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

const resolve = (keepShared = false) => resolveDataProfile({ shared, own, executable: EXECUTABLE, keepShared })

const versionLog = (...lines: string[]) => write(path.join(shared.userData, 'version.log'), `${lines.join('\n')}\n`)

const bootConfig = (config: Record<string, unknown>) =>
  write(path.join(shared.home, 'boot-config.json'), JSON.stringify(config))

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'data-profile-'))
  shared = { userData: path.join(root, 'CherryStudio'), home: path.join(root, '.cherrystudio') }
  own = { userData: path.join(root, 'EraAgent'), home: path.join(root, '.era-agent') }
  // Cherry Studio's own profile, on every machine below.
  write(path.join(shared.userData, 'Data', 'cherrystudio.sqlite'), 'cherry')
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('hasEraData', () => {
  it('does not take a profile only Cherry Studio used, or only a portable Era', () => {
    versionLog(...CHERRY_LINES, '0.4.1|win|prod|packaged|portable|2026-01-02T00:00:00.000Z')
    expect(hasEraData(shared.userData)).toBe(false)
  })

  it('recognizes an installed Era record among Cherry Studio ones', () => {
    versionLog(CHERRY_LINES[0], ERA_LINE, CHERRY_LINES[1])
    expect(hasEraData(shared.userData)).toBe(true)
  })

  it('recognizes a Dialogist ID sign-in', () => {
    write(path.join(shared.userData, 'Credentials', 'enterprise', 'dialogist-credentials.json'), '{}')
    expect(hasEraData(shared.userData)).toBe(true)
  })
})

describe('resolveDataProfile', () => {
  it('starts a clean install on empty folders beside Cherry Studio', () => {
    versionLog(...CHERRY_LINES)
    bootConfig({ 'app.disable_hardware_acceleration': true })
    expect(resolve()).toEqual({ kind: 'own', ...own })
  })

  it.each([
    { state: 'a broken settings file', content: '{not json' },
    { state: 'a pending move of its own', content: '{"temp.user_data_relocation":{"status":"pending"}}' }
  ])("is not held on the shared folders by Cherry Studio's $state on a clean install", ({ content }) => {
    versionLog(...CHERRY_LINES)
    write(path.join(shared.home, 'boot-config.json'), content)
    expect(resolve()).toEqual({ kind: 'own', ...own })
  })

  it('leaves Era data alone while the settings file that names its folder is broken', () => {
    versionLog(ERA_LINE)
    write(path.join(shared.home, 'boot-config.json'), '{not json')
    expect(resolve()).toEqual({ kind: 'shared' })
  })

  it('moves a profile that holds Era data', () => {
    versionLog(ERA_LINE)
    expect(resolve()).toEqual({ kind: 'migrate', source: shared, target: own, copyUserData: true })
  })

  it('does not move again once committed, though the old folder keeps its data', () => {
    versionLog(ERA_LINE)
    write(path.join(own.home, PROFILE_RECORD_FILE), '{}')
    expect(resolve()).toEqual({ kind: 'own', ...own })
  })

  it('never copies over a database the own folder already holds', () => {
    versionLog(ERA_LINE)
    write(path.join(own.userData, 'Data', 'cherrystudio.sqlite'), 'newer data')
    expect(resolve()).toEqual({ kind: 'own', ...own })
  })

  it('starts over when a copy was renamed into place but never committed', () => {
    versionLog(ERA_LINE)
    write(path.join(own.userData, 'Data', 'cherrystudio.sqlite'), 'half')
    write(path.join(own.userData, PENDING_COPY_MARKER))
    expect(resolve()).toMatchObject({ kind: 'migrate', copyUserData: true })
  })

  it('keeps a user-chosen data folder and moves only the home folder', () => {
    const custom = path.join(root, 'chosen')
    fs.mkdirSync(custom)
    bootConfig({ 'app.user_data_path': { [EXECUTABLE]: custom } })
    expect(resolve()).toEqual({
      kind: 'migrate',
      source: { userData: custom, home: shared.home },
      target: own,
      copyUserData: false
    })
  })

  it("ignores another executable's folder choice", () => {
    bootConfig({ 'app.user_data_path': { '/opt/cherry/cherry-studio': path.join(root, 'cherry-chosen') } })
    expect(resolve()).toEqual({ kind: 'own', ...own })
  })

  it('moves the shared default folder when the user had chosen it explicitly', () => {
    versionLog(ERA_LINE)
    bootConfig({ 'app.user_data_path': { [EXECUTABLE]: shared.userData } })
    expect(resolve()).toMatchObject({ kind: 'migrate', copyUserData: true })
  })

  it('changes nothing while the chosen folder is unavailable', () => {
    versionLog(ERA_LINE)
    bootConfig({ 'app.user_data_path': { [EXECUTABLE]: path.join(root, 'unplugged') } })
    expect(resolve()).toEqual({ kind: 'shared' })
  })

  it('lets a relocation the user requested finish first', () => {
    versionLog(ERA_LINE)
    bootConfig({ 'temp.user_data_relocation': { status: 'pending' } })
    expect(resolve()).toEqual({ kind: 'shared' })
  })

  it('stays on the previous folders for the launch after a failed move', () => {
    versionLog(ERA_LINE)
    expect(resolve(true)).toEqual({ kind: 'shared' })
  })
})

describe('readDataProfile', () => {
  const load = async ({ isPackaged = true, isPortable = false } = {}) => {
    vi.resetModules()
    vi.doMock('electron', () => ({
      app: { isPackaged, getPath: (key: string) => path.join(root, key) }
    }))
    vi.doMock('../../platform', () => ({ isLinux: false, isMac: false, isWin: true, isPortable }))
    return import('../dataProfile')
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('gives an installed Era its own folders', async () => {
    const { readDataProfile } = await load()
    expect(readDataProfile()).toMatchObject({ kind: 'own', userData: path.join(root, 'appData', 'EraAgent') })
  })

  it.each([
    { build: 'a portable build', options: { isPortable: true }, brand: 'era' },
    { build: 'a dev run', options: { isPackaged: false }, brand: 'era' },
    { build: 'a Cherry build', options: {}, brand: 'cherry' }
  ])('leaves $build on the folders it had', async ({ options, brand }) => {
    vi.stubGlobal('__APP_BRAND__', brand)
    const { readDataProfile } = await load(options)
    expect(readDataProfile()).toEqual({ kind: 'shared' })
  })
})

describe('resolveDataProfile for a portable build', () => {
  const PORTABLE_LINE = '0.4.1|win|prod|packaged|portable|2026-01-02T00:00:00.000Z'
  let data: string
  let home: string

  const resolvePortable = () =>
    resolveDataProfile({
      shared: { userData: data, home: shared.home },
      own: { userData: data, home },
      executable: EXECUTABLE,
      keepShared: false,
      portable: true
    })

  beforeEach(() => {
    data = path.join(root, 'portable', 'data')
    home = path.join(root, 'portable', 'era-agent-home')
    write(path.join(data, 'Data', 'cherrystudio.sqlite'), 'invented')
  })

  // Its database is already in place, which for an installed build would mean "nothing to move".
  it('moves the home folder beside data that Era has run on, and nothing else', () => {
    write(path.join(data, 'version.log'), `${PORTABLE_LINE}\n`)

    expect(resolvePortable()).toEqual({
      kind: 'migrate',
      source: { userData: data, home: shared.home },
      target: { userData: data, home },
      copyUserData: false,
      portable: true
    })
  })

  it("takes nothing from Cherry Studio's home folder into a data folder Era never ran on", () => {
    write(path.join(data, 'version.log'), `${CHERRY_LINES.join('\n')}\n`)

    expect(resolvePortable()).toEqual({ kind: 'own', userData: data, home })
  })

  it('does not move again once the home folder is committed', () => {
    write(path.join(data, 'version.log'), `${PORTABLE_LINE}\n`)
    write(path.join(home, PROFILE_RECORD_FILE), '{}')

    expect(resolvePortable()).toEqual({ kind: 'own', userData: data, home })
  })

  it('is not moved by a folder choice Cherry Studio saved beside it', () => {
    const chosen = path.join(root, 'cherry-chosen')
    fs.mkdirSync(chosen)
    bootConfig({ 'app.user_data_path': { [EXECUTABLE]: chosen } })

    expect(resolvePortable()).toEqual({ kind: 'own', userData: data, home })
  })
})
