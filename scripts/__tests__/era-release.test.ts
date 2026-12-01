/**
 * Guards what an Era release ships: the electron-builder config as it is merged with the base one,
 * and the steps of the release workflow, which otherwise only run once a release tag is pushed.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const require = createRequire(import.meta.url)
const builderRequire = createRequire(require.resolve('electron-builder'))
const { getConfig } = builderRequire('app-builder-lib/out/util/config/config')

const projectRoot = path.join(import.meta.dirname, '..', '..')
const notesPath = 'build/brand/era/release-notes.md'
const notes = readFileSync(path.join(projectRoot, notesPath), 'utf8')
const describedVersion = /^### Что изменилось в (\S+)/.exec(notes)?.[1] ?? ''
const workflow = parse(readFileSync(path.join(projectRoot, '.github/workflows/release-era-win.yml'), 'utf8'))

function runStep(name: string, cwd: string, env: Record<string, string> = {}) {
  const step = workflow.jobs['build-windows'].steps.find((candidate: { name: string }) => candidate.name === name)
  return spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run], {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8'
  })
}

describe('Era packaging config', () => {
  let config: {
    protocols: { schemes: string[] }[]
    linux: { mimeTypes: string[] }
    beforePack: string
    releaseInfo: { releaseNotes: string }
    extraResources: { from: string; to: string }[]
  }

  beforeAll(async () => {
    config = await getConfig(projectRoot, 'electron-builder.era.config.cjs', null)
  })

  it('writes the Era release notes into latest.yml, not the inherited Cherry Studio ones', () => {
    expect(config.releaseInfo.releaseNotes).toBe(notes)
    // The inherited notes are bilingual and open with Cherry's version; Era's may name Cherry in a sentence.
    expect(notes).toMatch(/^### Что изменилось в \d+\.\d+\.\d+\n/)
    expect(notes).not.toContain('<!--LANG:')
  })

  // Both app-update.yml and the NSIS installer take the folder name from this getter.
  it('keeps downloaded updates out of the folder Cherry Studio uses', () => {
    const { AppInfo } = builderRequire('app-builder-lib/out/appInfo')
    const appInfo = Object.create(AppInfo.prototype, { info: { value: { metadata: { name: 'CherryStudio' } } } })
    expect(appInfo.updaterCacheDirName).toBe('cherrystudio-updater')

    require(path.join(projectRoot, config.beforePack)).applyEraUpdaterCache(appInfo)

    expect(appInfo.updaterCacheDirName).toBe('era-agent-updater')
  })

  // A macOS or Linux package would otherwise claim Cherry Studio's links from the inherited lists.
  it('packages no claim on the Cherry Studio link scheme', () => {
    // The hook edits the lists it is given, so it gets copies of the shared config's.
    const packaged = { protocols: [...config.protocols], linux: { mimeTypes: [...config.linux.mimeTypes] } }

    require(path.join(projectRoot, config.beforePack)).dropCherryScheme(packaged)

    expect(packaged.protocols.flatMap(({ schemes }) => schemes)).toEqual(['era-agent'])
    expect(packaged.linux.mimeTypes).toEqual(['x-scheme-handler/era-agent'])
  })

  it.each(['LICENSE', 'NOTICE.txt'])('ships the vendored open-webSearch %s with the app', (file) => {
    const resource = config.extraResources.find(({ to }) => to === `open-web-search/${file}`)

    expect(resource?.from).toBe(`src/main/services/webSearch/openWebSearch/${file}`)
    expect(existsSync(path.join(projectRoot, resource!.from))).toBe(true)
  })
})

// The release job runs these steps with Git Bash; the suite runs them where bash is native.
describe.skipIf(process.platform === 'win32')('Era release workflow', () => {
  let workspace: string

  beforeEach(() => {
    workspace = mkdtempSync(path.join(tmpdir(), 'era-release-'))
    cpSync(path.join(projectRoot, notesPath), path.join(workspace, notesPath))
  })

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true })
  })

  it.each([
    ['era-v9.2.0', 'false'],
    ['era-v9.3.0-rc.1', 'true']
  ])('publishes a pushed %s tag as prerelease=%s, so stable installs only see stable', (tag, prerelease) => {
    const output = path.join(workspace, 'github-output')
    writeFileSync(output, '')

    // The step also names workflow inputs, which only a manual run substitutes.
    const result = runStep('Resolve release metadata', workspace, {
      GITHUB_REF_TYPE: 'tag',
      GITHUB_REF_NAME: tag,
      GITHUB_OUTPUT: output
    })

    expect(result.status, result.stderr).toBe(0)
    expect(readFileSync(output, 'utf8')).toContain(`prerelease=${prerelease}\n`)
    expect(readFileSync(output, 'utf8')).toContain(`version=${tag.slice('era-v'.length)}\n`)
  })

  it('stops a release whose notes were left from another version', () => {
    const check = (version: string) =>
      runStep('Check that the release notes describe this version', workspace, { VERSION: version }).status

    expect(check(describedVersion)).toBe(0)
    expect(check(`${describedVersion}-rc.1`)).toBe(0)
    expect(check('99.0.0')).not.toBe(0)
  })

  it.each(['LICENSE', 'NOTICE.txt'])('fails the build when the packaged app lacks the open-webSearch %s', (missing) => {
    const resources = path.join(workspace, 'dist/win-unpacked/resources/open-web-search')
    mkdirSync(resources, { recursive: true })
    writeFileSync(path.join(workspace, 'dist/setup.exe'), 'installer')
    writeFileSync(path.join(resources, 'LICENSE'), 'Apache License')
    writeFileSync(path.join(resources, 'NOTICE.txt'), 'notice')
    expect(runStep('Verify generated Windows artifacts', workspace).status).toBe(0)

    rmSync(path.join(resources, missing))
    const result = runStep('Verify generated Windows artifacts', workspace)

    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain(`open-webSearch ${missing} is missing`)
  })

  it('publishes a release text that names the model and lists the changes', () => {
    const bin = path.join(workspace, 'bin')
    mkdirSync(bin)
    // `gh release view` fails for a release that does not exist yet; creating it succeeds.
    writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\n[ "$2" != view ]\n')
    chmodSync(path.join(bin, 'gh'), 0o755)

    const result = runStep('Publish GitHub Release', workspace, {
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      TAG: `era-v${describedVersion}`,
      VERSION: describedVersion,
      PRERELEASE: 'false'
    })
    const body = readFileSync(path.join(workspace, 'release-notes.md'), 'utf8')

    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toBe('')
    expect(body).toContain(`## Era Agent v${describedVersion} (Windows x64)`)
    expect(body).toContain('(`Qwen 3.8 27B | Dialogist`, 128K')
    expect(body).toContain(notes.trim())
  })
})
