import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import { app } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'

const mocks = vi.hoisted(() => ({
  toAsarUnpackedPath: vi.fn((filePath: string) => filePath)
}))

vi.mock('@main/utils/asar', () => ({
  toAsarUnpackedPath: mocks.toAsarUnpackedPath
}))

import { BUILTIN_AGENT_PLUGIN_NAME, loadBuiltinAgentDefaults } from '../builtinAgentDefinition'
import {
  getBuiltinAgentPluginDirectory,
  loadBuiltinAgentDefinition,
  provisionBuiltinAgent
} from '../BuiltinAgentProvisioner'

const TEMPLATE_AGENT_JSON = JSON.stringify({
  name: { 'en-US': 'Cherry Assistant', 'zh-CN': 'Cherry Assistant CN' },
  type: 'pi-durable',
  instructions: { 'en-US': 'English instructions', 'zh-CN': 'Chinese instructions' },
  configuration: { permission_mode: 'default' },
  skills: ['cherry-assistant-guide']
})
const SUPPORT_AGENT_JSON = JSON.stringify({
  name: { 'en-US': 'Cherry Support', 'zh-CN': 'Cherry Support CN' },
  instructions: { 'en-US': 'Support instructions', 'zh-CN': 'Chinese support instructions' },
  configuration: { permission_mode: 'acceptEdits' },
  skills: ['cherry-assistant-guide', 'faq-collector', 'cherry-studio-feedback', 'issue-reporter']
})
const RC5_STOCK_SOUL_PATH = fileURLToPath(new URL('./fixtures/cherry-assistant-rc5-soul.md', import.meta.url))
const PR17870_INTERIM_STOCK_SOUL_PATH = fileURLToPath(
  new URL('./fixtures/cherry-assistant-pr17870-interim-soul.md', import.meta.url)
)

function writeFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content)
}

describe('BuiltinAgentProvisioner', () => {
  let templateRoot: string
  let templateDir: string
  let agentDataPath: string

  beforeEach(() => {
    MockMainPreferenceServiceUtils.resetMocks()
    mocks.toAsarUnpackedPath.mockClear()
    templateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-agent-template-'))
    templateDir = path.join(templateRoot, 'cherry-assistant')
    agentDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-agent-data-'))

    vi.spyOn(application, 'getPath').mockReturnValue(templateRoot)
    vi.mocked(app.getLocale).mockReturnValue('en-US')

    writeFile(path.join(templateDir, '.claude', '.claude-plugin', 'plugin.json'), '{"name":"cherry-assistant-builtin"}')
    writeFile(path.join(templateDir, '.claude', 'skills', 'cherry-assistant-guide', 'SKILL.md'), 'SKILL_V1')
    writeFile(path.join(templateDir, 'SOUL.md'), 'TEMPLATE_SOUL')
    writeFile(path.join(templateDir, 'USER.md'), 'TEMPLATE_USER')
    writeFile(path.join(templateDir, 'memory', 'FACT.md'), 'TEMPLATE_FACT')
    writeFile(path.join(templateDir, 'agent.json'), TEMPLATE_AGENT_JSON)
    writeFile(path.join(templateRoot, 'cherry-support', 'SOUL.md'), 'SUPPORT_SOUL')
    writeFile(path.join(templateRoot, 'cherry-support', 'USER.md'), 'SUPPORT_USER')
    writeFile(path.join(templateRoot, 'cherry-support', 'memory', 'FACT.md'), 'SUPPORT_FACT')
    writeFile(path.join(templateRoot, 'cherry-support', 'agent.json'), SUPPORT_AGENT_JSON)
  })

  afterEach(() => {
    fs.rmSync(templateRoot, { recursive: true, force: true })
    fs.rmSync(agentDataPath, { recursive: true, force: true })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('uses the brand startup language, not the system locale, when app.language is unset', () => {
    // Era pins ru-RU and does not follow the OS locale, so a zh-CN system must not select
    // the Chinese template strings; ru is absent from the template, so en-US applies.
    vi.mocked(app.getLocale).mockReturnValue('zh-CN')

    expect(loadBuiltinAgentDefinition('assistant')).toMatchObject({
      name: 'Cherry Assistant',
      instructions: 'English instructions'
    })
  })

  it('prefers app.language over the brand startup language', () => {
    MockMainPreferenceServiceUtils.setPreferenceValue('app.language', 'zh-CN')
    vi.mocked(app.getLocale).mockReturnValue('en-US')

    expect(loadBuiltinAgentDefinition('assistant')).toMatchObject({
      name: 'Cherry Assistant CN',
      instructions: 'Chinese instructions'
    })
  })

  it('loads bundled skills from the app-owned plugin directory', () => {
    expect(getBuiltinAgentPluginDirectory('assistant')).toBe(path.join(templateDir, '.claude'))

    expect(loadBuiltinAgentDefinition('assistant')?.skills).toEqual(['cherry-assistant-guide'])
  })

  it('keeps the canonical bundled plugin name aligned with its manifest', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(templateDir, '.claude', '.claude-plugin', 'plugin.json'), 'utf-8')
    )
    expect(manifest.name).toBe(BUILTIN_AGENT_PLUGIN_NAME)
  })

  it('loads Cherry Support identity from its own package and plugins from Cherry Assistant', () => {
    vi.stubGlobal('__APP_BRAND__', 'cherry')
    expect(loadBuiltinAgentDefinition('support')).toMatchObject({
      name: 'Cherry Support',
      instructions: 'Support instructions',
      skills: ['cherry-assistant-guide', 'faq-collector', 'cherry-studio-feedback', 'issue-reporter']
    })
    expect(getBuiltinAgentPluginDirectory('support')).toBe(path.join(templateDir, '.claude'))
  })

  it('builds creation defaults from the bundled Agent definition', () => {
    expect(loadBuiltinAgentDefaults('assistant')).toEqual({
      name: 'Cherry Assistant',
      type: 'pi-durable',
      configuration: { permission_mode: 'default', builtin_role: 'assistant' }
    })
  })

  it('rejects invalid bundled creation defaults', () => {
    writeFile(
      path.join(templateDir, 'agent.json'),
      JSON.stringify({ name: 'Cherry Assistant', configuration: { permission_mode: 'invalid' } })
    )

    expect(() => loadBuiltinAgentDefaults('assistant')).toThrow(
      'Builtin Agent package configuration is invalid for assistant'
    )
  })

  it('rejects a runtime the app cannot use', () => {
    writeFile(
      path.join(templateDir, 'agent.json'),
      JSON.stringify({ name: 'Cherry Assistant', type: 'unknown', configuration: {} })
    )

    expect(() => loadBuiltinAgentDefaults('assistant')).toThrow('Builtin Agent package type is invalid for assistant')
  })

  it('copies persona and memory templates into agent data without copying product files', async () => {
    const result = await provisionBuiltinAgent(agentDataPath, 'assistant')

    expect(fs.existsSync(path.join(agentDataPath, '.claude'))).toBe(false)
    expect(fs.readFileSync(path.join(agentDataPath, 'SOUL.md'), 'utf-8')).toBe('TEMPLATE_SOUL')
    expect(fs.readFileSync(path.join(agentDataPath, 'USER.md'), 'utf-8')).toBe('TEMPLATE_USER')
    expect(fs.readFileSync(path.join(agentDataPath, 'memory', 'FACT.md'), 'utf-8')).toBe('TEMPLATE_FACT')
    expect(result).toEqual({
      name: 'Cherry Assistant',
      type: 'pi-durable',
      instructions: 'English instructions',
      configuration: { permission_mode: 'default' },
      skills: ['cherry-assistant-guide']
    })
  })

  it('initializes empty persona placeholders from the bundled templates', async () => {
    writeFile(path.join(agentDataPath, 'SOUL.md'), '')
    writeFile(path.join(agentDataPath, 'USER.md'), '')

    await provisionBuiltinAgent(agentDataPath, 'assistant')

    expect(fs.readFileSync(path.join(agentDataPath, 'SOUL.md'), 'utf-8')).toBe('TEMPLATE_SOUL')
    expect(fs.readFileSync(path.join(agentDataPath, 'USER.md'), 'utf-8')).toBe('TEMPLATE_USER')
  })

  it('migrates the exact restrictive SOUL.md bundled in v2.0.0-rc.5', async () => {
    writeFile(path.join(agentDataPath, 'SOUL.md'), fs.readFileSync(RC5_STOCK_SOUL_PATH, 'utf-8'))

    await provisionBuiltinAgent(agentDataPath, 'assistant')

    expect(fs.readFileSync(path.join(agentDataPath, 'SOUL.md'), 'utf-8')).toBe('TEMPLATE_SOUL')
  })

  it('migrates the exact interim SOUL.md bundled during PR #17870', async () => {
    writeFile(path.join(agentDataPath, 'SOUL.md'), fs.readFileSync(PR17870_INTERIM_STOCK_SOUL_PATH, 'utf-8'))

    await provisionBuiltinAgent(agentDataPath, 'assistant')

    expect(fs.readFileSync(path.join(agentDataPath, 'SOUL.md'), 'utf-8')).toBe('TEMPLATE_SOUL')
  })

  it('preserves a user edit made to the legacy bundled SOUL.md', async () => {
    const stockSoul = fs.readFileSync(RC5_STOCK_SOUL_PATH, 'utf-8')
    const customizedSoul = stockSoul.replace('warm, patient', 'warm, direct ')
    expect(Buffer.byteLength(customizedSoul)).toBe(Buffer.byteLength(stockSoul))
    writeFile(path.join(agentDataPath, 'SOUL.md'), customizedSoul)

    await provisionBuiltinAgent(agentDataPath, 'assistant')

    expect(fs.readFileSync(path.join(agentDataPath, 'SOUL.md'), 'utf-8')).toBe(customizedSoul)
  })

  it('initializes missing memory templates after the agent data directory creates memory', async () => {
    fs.mkdirSync(path.join(agentDataPath, 'memory'), { recursive: true })

    await provisionBuiltinAgent(agentDataPath, 'assistant')

    expect(fs.readFileSync(path.join(agentDataPath, 'memory', 'FACT.md'), 'utf-8')).toBe('TEMPLATE_FACT')
  })

  it('preserves user-owned persona and memory files across provisioning', async () => {
    await provisionBuiltinAgent(agentDataPath, 'assistant')
    fs.writeFileSync(path.join(agentDataPath, 'SOUL.md'), 'CUSTOM_SOUL')
    fs.writeFileSync(path.join(agentDataPath, 'USER.md'), 'CUSTOM_USER')
    fs.writeFileSync(path.join(agentDataPath, 'memory', 'FACT.md'), 'CUSTOM_FACT')

    await provisionBuiltinAgent(agentDataPath, 'assistant')

    expect(fs.readFileSync(path.join(agentDataPath, 'SOUL.md'), 'utf-8')).toBe('CUSTOM_SOUL')
    expect(fs.readFileSync(path.join(agentDataPath, 'USER.md'), 'utf-8')).toBe('CUSTOM_USER')
    expect(fs.readFileSync(path.join(agentDataPath, 'memory', 'FACT.md'), 'utf-8')).toBe('CUSTOM_FACT')
  })

  it('returns undefined for unknown builtin roles', async () => {
    expect(await provisionBuiltinAgent(agentDataPath, 'skill-creator')).toBeUndefined()
    expect(fs.existsSync(path.join(agentDataPath, '.claude'))).toBe(false)
  })

  it('returns undefined when the template directory is missing', async () => {
    fs.rmSync(templateDir, { recursive: true })

    expect(await provisionBuiltinAgent(agentDataPath, 'assistant')).toBeUndefined()
    expect(fs.existsSync(path.join(agentDataPath, '.claude'))).toBe(false)
  })

  it('does not initialize agent data when agent.json is malformed', async () => {
    fs.writeFileSync(path.join(templateDir, 'agent.json'), '{not json')

    expect(await provisionBuiltinAgent(agentDataPath, 'assistant')).toBeUndefined()
    expect(fs.existsSync(path.join(agentDataPath, 'SOUL.md'))).toBe(false)
  })
})

// The packaged prompts, not fixtures: Era lists the built-in assistant as the General Agent.
describe('Era built-in assistant name in the packaged prompts', () => {
  beforeEach(() => {
    MockMainPreferenceServiceUtils.resetMocks()
    vi.spyOn(application, 'getPath').mockReturnValue(path.resolve('resources/builtin-agents'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ['en-US', 'General Agent'],
    ['ru-RU', 'Общий агент'],
    ['zh-CN', '通用智能体']
  ] as const)('calls it by its listed name in %s, itself and from Support', (language, listedName) => {
    MockMainPreferenceServiceUtils.setPreferenceValue('app.language', language)

    for (const role of ['assistant', 'support']) {
      const instructions = loadBuiltinAgentDefinition(role)?.instructions
      expect(instructions).toContain(listedName)
      expect(instructions).not.toMatch(/Era Assistant|Era Ассистент|\{\{/)
    }
  })

  it('leaves Support its own name', () => {
    MockMainPreferenceServiceUtils.setPreferenceValue('app.language', 'ru-RU')

    expect(loadBuiltinAgentDefinition('support')?.instructions).toContain('you are Era Support')
  })
})
