/**
 * A report is handed to another person, so no secret may be in it, whichever source it came from.
 * Every value here is invented; the shaped ones are assembled so that secret scanners ignore them.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { insertAgentSessionMessages, setupTestDatabase } from '@test-helpers/db'
import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import StreamZip from 'node-stream-zip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { agentSessionTable } from '@data/db/schemas/agentSession'
import { agentWorkspaceTable } from '@data/db/schemas/agentWorkspace'
import { agentChannelService } from '@data/services/AgentChannelService'
import { mcpServerService } from '@data/services/McpServerService'
import { messageService } from '@data/services/MessageService'
import { providerService } from '@data/services/ProviderService'
import { topicService } from '@data/services/TopicService'
import { RUSSIAN_PROVIDER_PRESETS } from '@shared/data/presets/russianProviders'

import { DiagnosticBundleService } from '../DiagnosticBundleService'

const electronMocks = vi.hoisted(() => ({ showSaveDialog: vi.fn() }))

vi.mock('electron', () => ({
  app: { getLocale: () => 'ru-RU', getName: () => 'Era Agent', getVersion: () => '9.9.9', isPackaged: true },
  dialog: { showSaveDialog: electronMocks.showSaveDialog }
}))

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory({ WindowManager: { getWindow: () => ({}) } })
})

const SECRET = {
  // No recognizable shape: removed only because the app has them configured.
  providerKey: 'invented-provider-value-Qm7pL2xv',
  mcpEnv: 'invented-env-value-8dKq2mmm',
  mcpHeader: 'invented-header-value-55aa',
  customHeader: 'invented-org-value-7731',
  channelToken: 'invented-channel-value-xyz987',
  webdav: 'invented-webdav-value-31',
  notion: 'invented-notion-value-64',
  searchKey: 'invented-search-value-92',
  proxy: 'inventedProxyPw42',
  gateway: 'invented-gateway-value-18',
  // The Russian providers' keys, each configured under its preset.
  yandex: 'invented-yandex-value-4411',
  mws: 'invented-mws-value-4422',
  cloudru: 'invented-cloudru-value-4433',
  neuraldeep: 'invented-neuraldeep-value-4444',
  justai: 'invented-justai-value-4455',
  // Never configured: recognized by their shape or the name beside them.
  sk: 'sk-' + 'proj-invented0123456789abcdefgh',
  dialogist: 'dmcp_' + 'inventedtoken12345',
  jwt: 'eyJ' + 'pbnZlbnRlZCI6MX0.eyJzdWIiOiJub2JvZHkifQ.aW52ZW50ZWRzaWc',
  bearer: 'invented-bearer-abcdef123456',
  basic: 'aW52ZW50ZWQ6cGFzc3dvcmQ=',
  refresh: 'invented-refresh-value-0099',
  cookie: 'invented-cookie-value-123',
  urlPassword: 'inventedUrlPw77',
  queryKey: 'invented-query-value-314',
  password: 'invented-password-value-42',
  argToken: 'invented-argument-value-27',
  flag: 'invented-flag-value-58',
  quoted: 'invented words behind a quote',
  sessionKey: 'invented-session-key-value-73',
  // Never configured, as after a key was replaced: Yandex and MWS keys have a shape of their own.
  yandexShaped: 'AQVN' + 'inventedInventedInventedInvented012345',
  mwsShaped: 'v1.mws' + 'InventedInventedInvented.invented-0123456789'
}

const CHAT_TEXT = 'invented chat sentence about a purple lighthouse'

const LEAKY_TEXT = [
  `Authorization: Bearer ${SECRET.bearer}`,
  `Cookie: sid=${SECRET.cookie}`,
  `upstream rejected ${SECRET.sk} and ${SECRET.dialogist}`,
  `jwt ${SECRET.jwt}`,
  `Basic ${SECRET.basic}`,
  `refresh_token=${SECRET.refresh}`,
  `password: ${SECRET.password}`,
  `via http://someone:${SECRET.urlPassword}@proxy.invented.example:3128`,
  `GET https://api.invented.example/v1?api_key=${SECRET.queryKey}`,
  `provider answered for ${SECRET.providerKey} ${SECRET.mcpEnv} ${SECRET.mcpHeader} ${SECRET.customHeader}`,
  `also ${SECRET.channelToken} ${SECRET.webdav} ${SECRET.notion} ${SECRET.searchKey} ${SECRET.gateway}`,
  `proxy password ${SECRET.proxy}`,
  `spawn server --api-key ${SECRET.flag} --port 80`,
  `password="${SECRET.quoted}"`,
  `session_key=${SECRET.sessionKey}`,
  `Unauthorized: ${RUSSIAN_PROVIDER_PRESETS.map((id) => SECRET[id]).join(' ')}`,
  `revoked ${SECRET.yandexShaped} then ${SECRET.mwsShaped} was refused`
]

function dayOf(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

describe('report archive secrets', () => {
  const dbh = setupTestDatabase()
  let workDir: string
  let destination: string

  beforeEach(async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'report-secrets-'))
    destination = path.join(workDir, 'report.zip')
    const roots: Record<string, string> = {
      'app.logs': path.join(workDir, 'logs'),
      'app.temp': path.join(workDir, 'temp'),
      'app.crash_dumps': path.join(workDir, 'crashes'),
      'feature.trace': path.join(workDir, 'traces'),
      'sys.downloads': path.join(workDir, 'downloads'),
      // Preset providers are checked against the edition in the packaged package.json.
      'app.root': path.join(workDir, 'root')
    }
    await Promise.all(Object.values(roots).map((dir) => mkdir(dir, { recursive: true })))
    await writeFile(path.join(roots['app.root'], 'package.json'), '{}')
    vi.mocked(application.getPath).mockImplementation((key: string, fileName?: string) => {
      const root = roots[key] ?? workDir
      return fileName ? path.join(root, fileName) : root
    })
    electronMocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: destination })
    await seedEverySource(roots)
  })

  afterEach(async () => {
    MockMainPreferenceServiceUtils.resetMocks()
    await rm(workDir, { recursive: true, force: true })
  })

  async function seedEverySource(roots: Record<string, string>) {
    const preference = MockMainPreferenceServiceUtils.setPreferenceValue
    preference('app.proxy.url', `http://someone:${SECRET.proxy}@10.0.0.9:3128`)
    preference('data.backup.webdav.pass', SECRET.webdav)
    preference('data.integration.notion.api_key', SECRET.notion)
    preference('feature.api_gateway.api_key', SECRET.gateway)
    preference('chat.web_search.provider_overrides', { tavily: { apiKeys: [SECRET.searchKey] } })
    preference('app.user.name', 'Invented Person')

    providerService.create({ providerId: 'invented-llm', name: 'Invented LLM' })
    providerService.addApiKey('invented-llm', SECRET.providerKey, 'main')
    for (const preset of RUSSIAN_PROVIDER_PRESETS) {
      providerService.create({ providerId: preset, presetProviderId: preset, name: `Invented ${preset}` })
      providerService.addApiKey(preset, SECRET[preset], 'main')
    }
    mcpServerService.create({
      name: 'invented-tools',
      type: 'stdio',
      command: 'npx',
      args: ['invented-mcp', '--token', SECRET.argToken],
      env: { INVENTED_API_KEY: SECRET.mcpEnv },
      headers: { Authorization: `Bearer ${SECRET.mcpHeader}`, 'X-Invented-Org': SECRET.customHeader }
    })
    agentChannelService.createChannel({
      type: 'telegram',
      name: 'Invented Bot',
      workspace: { type: 'system' },
      isActive: false,
      config: { bot_token: SECRET.channelToken, allowed_chat_ids: [] }
    })

    const topic = topicService.create({ name: 'Invented topic' })
    messageService.create(topic.id, {
      role: 'user',
      status: 'success',
      data: { parts: [{ type: 'text', text: [CHAT_TEXT, ...LEAKY_TEXT].join('\n') }] }
    })

    await dbh.db
      .insert(agentWorkspaceTable)
      .values({ id: 'invented-ws', name: 'ws', path: '/tmp/invented-ws', type: 'user', orderKey: 'a0' })
    await dbh.db
      .insert(agentSessionTable)
      .values({ id: 'invented-session', name: 'Invented session', workspaceId: 'invented-ws', orderKey: 'a0' })
    insertAgentSessionMessages(dbh.db, {
      id: 'invented-agent-message',
      sessionId: 'invented-session',
      role: 'assistant',
      status: 'success',
      data: {
        parts: [
          { type: 'text', text: [CHAT_TEXT, ...LEAKY_TEXT].join('\n') },
          {
            type: 'data-invented-tool',
            data: { input: { password: SECRET.password, env: { ANY: SECRET.cookie } } }
          } as never
        ]
      }
    })

    const now = Date.now()
    const line = (record: Record<string, unknown>) =>
      `${JSON.stringify({ timestamp: new Date(now).toISOString(), module: 'Invented', ...record })}\n`
    const logLines = [
      ...LEAKY_TEXT.map((message) => line({ level: 'error', message })),
      line({
        level: 'error',
        message: 'request failed',
        headers: { authorization: `Bearer ${SECRET.bearer}`, cookie: `sid=${SECRET.cookie}`, 'content-type': 'a/b' },
        responseBody: JSON.stringify({ refresh_token: SECRET.refresh, access_token: SECRET.jwt }),
        requestBodyValues: { messages: [{ role: 'user', content: CHAT_TEXT }] },
        usage: { inputTokens: 12, totalTokens: 34 }
      }),
      line({ level: 'error', message: `API call failed with status 401 for ${SECRET.sk}`, status: 401 })
    ].join('')
    await writeFile(path.join(roots['app.logs'], `app.${dayOf(now)}.log`), logLines)
    await writeFile(path.join(roots['app.logs'], `app-error.${dayOf(now)}.log`), logLines)

    await mkdir(path.join(roots['feature.trace'], 'topic'), { recursive: true })
    await writeFile(
      path.join(roots['feature.trace'], 'topic', 'trace'),
      `${JSON.stringify({
        startTime: now,
        attributes: {
          'http.request.headers': JSON.stringify({ authorization: `Bearer ${SECRET.bearer}` }),
          inputs: JSON.stringify({ messages: [{ content: [CHAT_TEXT, ...LEAKY_TEXT].join(' ') }] })
        }
      })}\n`
    )
  }

  async function collect(includeChats: boolean) {
    const result = await new DiagnosticBundleService().exportBundle(
      {
        includeLogs: true,
        includeTraces: includeChats,
        includeChatRecords: includeChats,
        includeSettings: true,
        description: `It broke. ${LEAKY_TEXT.join(' ')}`,
        range: '24h'
      },
      'window'
    )
    expect(result.status).toBe('saved')

    const zip = new StreamZip.async({ file: destination })
    const files: Record<string, string> = {}
    for (const name of Object.keys(await zip.entries())) files[name] = (await zip.entryData(name)).toString('utf8')
    await zip.close()
    return files
  }

  const leaked = (files: Record<string, string>) =>
    Object.entries(files).flatMap(([name, content]) =>
      Object.entries(SECRET)
        .filter(([, value]) => content.includes(value))
        .map(([kind]) => `${kind} in ${name}`)
    )

  it('keeps every secret out of every source, chat records included', async () => {
    const files = await collect(true)

    expect(Object.keys(files).map((name) => name.replace(/\d{4}-\d{2}-\d{2}|[0-9a-f]{8,}/g, '*'))).toEqual(
      expect.arrayContaining([
        'diagnostics.json',
        'description.txt',
        'logs/app.*.log',
        'logs/app-error.*.log',
        'scan/findings.json',
        'settings/preferences.json',
        'settings/providers.json',
        'settings/mcp-servers.json',
        'chats/topics.jsonl',
        'chats/messages.jsonl',
        'chats/agent-sessions.jsonl',
        'chats/agent-session-messages.jsonl'
      ])
    )
    expect(Object.keys(files).some((name) => name.startsWith('traces/'))).toBe(true)
    expect(leaked(files)).toEqual([])
    // Redaction leaves the rest readable.
    expect(files['chats/messages.jsonl']).toContain(CHAT_TEXT)
    expect(files['description.txt']).toContain('It broke.')
    expect(files['settings/providers.json']).toContain('Invented LLM')
    for (const preset of RUSSIAN_PROVIDER_PRESETS) {
      expect(files['settings/providers.json']).toContain(`Invented ${preset}`)
    }
    expect(files['settings/mcp-servers.json']).toContain('invented-mcp')
    expect(JSON.parse(files['chats/messages.jsonl']).role).toBe('user')
  })

  it('leaves chat text and traces out unless asked for', async () => {
    const files = await collect(false)

    expect(Object.keys(files).filter((name) => /^(chats|traces)\//.test(name))).toEqual([])
    expect(Object.values(files).filter((content) => content.includes(CHAT_TEXT))).toEqual([])
    expect(leaked(files)).toEqual([])

    const logName = Object.keys(files).find((name) => name.startsWith('logs/app.'))!
    const records = files[logName]
      .trim()
      .split('\n')
      .map((record) => JSON.parse(record))
    const failed = records.find((record) => record.message === 'request failed')
    expect(failed.headers['content-type']).toBe('a/b')
    expect(failed.usage).toEqual({ inputTokens: 12, totalTokens: 34 })
  })

  it('says which Era it came from, under a name the user can recognize', async () => {
    const files = await collect(false)

    expect(JSON.parse(files['diagnostics.json'])).toMatchObject({
      distribution: { buildType: 'installer', updateChannel: 'latest' },
      redaction: { configuredSecretsRead: true },
      system: { application: { version: '9.9.9' } }
    })
    expect(files['settings/preferences.json']).not.toContain('Invented Person')
    expect(electronMocks.showSaveDialog.mock.calls[0][1].defaultPath).toMatch(
      /downloads[\\/]Era-Agent-report-9\.9\.9-\d{4}-\d{2}-\d{2}\.zip$/
    )
  })
})
