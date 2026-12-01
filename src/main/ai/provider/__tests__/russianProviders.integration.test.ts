/**
 * What each Russian provider receives, checked on a loopback server: the model list and a
 * streamed tool call go through the real config builder, listing and AI SDK adapter.
 * Every folder, project, key and model entry here is invented.
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'

import { createOpenAICompatible, type OpenAICompatibleProviderSettings } from '@ai-sdk/openai-compatible'
import { jsonSchema, type ModelMessage, streamText, tool } from 'ai'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { createRegistry } from '@cherrystudio/provider-registry'
import { bundledCatalog } from '@cherrystudio/provider-registry/data'
import type * as CustomFetchModule from '@main/ai/utils/customFetch'
import { ENDPOINT_TYPE, MODEL_CAPABILITY } from '@shared/data/types/model'
import type { Provider } from '@shared/data/types/provider'
import { classifyFailure } from '@shared/utils/failure'

import { makeModel } from '../../__tests__/fixtures/model'
import { makeProvider } from '../../__tests__/fixtures/provider'

const catalog = createRegistry(bundledCatalog)

vi.mock('@main/data/services/ProviderService', () => ({
  providerService: {
    getRotatedApiKey: () => 'invented-key',
    resolveApiKey: () => ({ value: 'invented-key', apiKeySelection: { attribution: 'unknown' } })
  }
}))

vi.mock('@main/data/services/ProviderRegistryService', () => ({
  providerRegistryService: {
    isRegistryProvider: () => false,
    resolveModel: (_provider: unknown, modelId: string) => ({ presetModel: catalog.findModel(modelId) })
  }
}))

vi.mock('@main/services/CopilotService', () => ({ copilotService: {} }))

// `net.fetch` has no Chromium behind it under Vitest; the loopback server is reached with Node's.
vi.mock('@main/ai/utils/customFetch', async () => ({
  ...(await vi.importActual<typeof CustomFetchModule>('@main/ai/utils/customFetch')),
  customFetch: (input: string | URL | Request, init?: RequestInit) => globalThis.fetch(input, init)
}))

const { providerToAiSdkConfig } = await import('../config')
const { listModels } = await import('../listModels')

interface Received {
  url: string
  headers: IncomingHttpHeaders
  body: Record<string, unknown>
}

const received: Received[] = []
let listed: unknown[] = []
let stream: string
let server: Server
let origin: string

const eventStream = (...choices: object[]) =>
  [...choices.map((choice) => JSON.stringify({ id: 'x', choices: [{ index: 0, ...choice }] })), '[DONE]']
    .map((data) => `data: ${data}\n\n`)
    .join('')

/** As Yandex streams a tool call from its hosted open models: later deltas carry empty strings. */
const toolCallStream = eventStream(
  { delta: { role: 'assistant' } },
  { delta: { tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: 'add', arguments: '' } }] } },
  { delta: { tool_calls: [{ index: 0, id: '', type: '', function: { name: '', arguments: '{"a":1,' } }] } },
  { delta: { tool_calls: [{ index: 0, id: '', type: '', function: { name: '', arguments: '"b":2}' } }] } },
  { delta: {}, finish_reason: 'tool_calls' }
)

/** As YandexGPT streams one: whole, in one chunk, with the function's name as its id. */
const namedCallStream = eventStream({
  delta: {
    role: 'assistant',
    tool_calls: [{ index: 0, id: 'add', type: 'function', function: { name: 'add', arguments: '{"a":1,"b":2}' } }]
  },
  finish_reason: 'tool_calls'
})

beforeAll(async () => {
  server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => (raw += chunk))
    request.on('end', () => {
      received.push({ url: request.url!, headers: request.headers, body: raw ? JSON.parse(raw) : {} })
      if (request.url!.endsWith('/models')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ object: 'list', data: listed }))
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(stream)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

afterAll(() => new Promise((resolve) => server.close(resolve)))

beforeEach(() => {
  received.length = 0
  listed = []
  stream = toolCallStream
})

/** The bundled registry's connection config, moved to the loopback server. */
function provider(id: string, path: string, projectId?: string): Provider {
  const preset = bundledCatalog.providers.providers.find((entry) => entry.id === id)!
  const endpoint = preset.endpointConfigs![ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]
  return makeProvider({
    id,
    presetProviderId: id,
    name: preset.name,
    defaultChatEndpoint: ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS,
    endpointConfigs: { [ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS]: { ...endpoint, baseUrl: `${origin}${path}` } },
    settings: projectId ? { projectId } : {}
  })
}

/** The registry's address of a preset, without its host. */
const presetPath = (id: string): string =>
  bundledCatalog.providers.providers
    .find((entry) => entry.id === id)!
    .endpointConfigs![ENDPOINT_TYPE.OPENAI_CHAT_COMPLETIONS].baseUrl!.replace(/^https:\/\/[^/]+/, '')

async function send(target: Provider, modelId: string, messages: ModelMessage[]) {
  const model = makeModel({ id: `${target.id}::${modelId}`, providerId: target.id, apiModelId: modelId })
  const config = await providerToAiSdkConfig(target, model)
  const sdk = createOpenAICompatible(config.providerSettings as OpenAICompatibleProviderSettings)
  const result = streamText({
    model: sdk.chatModel(modelId),
    messages,
    maxOutputTokens: 64,
    stopSequences: ['END'],
    toolChoice: 'required',
    tools: {
      add: tool({
        description: 'Adds two numbers',
        inputSchema: jsonSchema<{ a: number; b: number }>({
          type: 'object',
          properties: { a: { type: 'number' }, b: { type: 'number' } }
        })
      })
    },
    maxRetries: 0
  })
  const toolCalls = await result.toolCalls
  return { request: received.at(-1)!, toolCalls }
}

const chat = (target: Provider, modelId: string) => send(target, modelId, [{ role: 'user', content: 'add 1 and 2' }])

const listing = async (target: Provider) =>
  (await listModels(target, undefined, { throwOnError: true })).models.map((model) => ({
    id: model.apiModelId,
    tools: model.capabilities?.includes(MODEL_CAPABILITY.FUNCTION_CALL),
    context: model.contextWindow
  }))

describe('Yandex AI Studio', () => {
  const yandex = () => provider('yandex', presetPath('yandex'), 'b1ginventedfolder')

  it('lists the chat models of the entered folder without the folder in their ids', async () => {
    listed = [
      { id: 'gpt://b1ginventedfolder/yandexgpt/latest', object: 'model' },
      { id: 'gpt://b1ginventedfolder/yandexgpt-lite/latest', object: 'model' },
      { id: 'gpt://b1ginventedfolder/qwen3.6-35b-a3b/latest', object: 'model' },
      { id: 'gpt://b1gsharedfolder/gpt-oss-120b/latest', object: 'model' },
      { id: 'emb://b1ginventedfolder/text-embeddings/latest', object: 'model' }
    ]

    expect(await listing(yandex())).toEqual([
      { id: 'yandexgpt/latest', tools: true, context: 32_768 },
      // Tool calling of the Lite model is shown nowhere, so it is not claimed.
      { id: 'yandexgpt-lite/latest', tools: false, context: 32_768 },
      { id: 'qwen3.6-35b-a3b/latest', tools: true, context: undefined },
      { id: 'gpt://b1gsharedfolder/gpt-oss-120b/latest', tools: true, context: 131_072 }
    ])
    expect(received[0].url).toBe('/v1/models')
    expect(received[0].headers['openai-project']).toBe('b1ginventedfolder')
    expect(received[0].headers.authorization).toBe('Bearer invented-key')
  })

  it('sends the model as a URI of the folder and only parameters it accepts', async () => {
    const { request, toolCalls } = await chat(yandex(), 'yandexgpt/latest')

    expect(request.url).toBe('/v1/chat/completions')
    expect(request.headers['openai-project']).toBe('b1ginventedfolder')
    expect(request.body.model).toBe('gpt://b1ginventedfolder/yandexgpt/latest')
    expect(request.body.tool_choice).toBe('auto')
    expect(request.body).not.toHaveProperty('stream_options')
    expect(toolCalls).toMatchObject([{ toolCallId: 'call-1', toolName: 'add', input: { a: 1, b: 2 } }])
  })

  it('gives a repeated YandexGPT call id a unique one and sends Yandex its own back', async () => {
    stream = namedCallStream
    const first = await chat(yandex(), 'yandexgpt/latest')
    const second = await chat(yandex(), 'yandexgpt/latest')
    const ids = [first, second].map((turn) => turn.toolCalls[0].toolCallId)

    expect(ids[0]).not.toBe(ids[1])
    expect(first.toolCalls).toMatchObject([{ toolName: 'add', input: { a: 1, b: 2 } }])

    const history = await send(
      yandex(),
      'yandexgpt/latest',
      ids.flatMap((toolCallId): ModelMessage[] => [
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId, toolName: 'add', input: {} }] },
        {
          role: 'tool',
          content: [{ type: 'tool-result', toolCallId, toolName: 'add', output: { type: 'text', value: '3' } }]
        }
      ])
    )
    expect(history.request.body.messages).toMatchObject([
      { role: 'assistant', tool_calls: [{ id: 'add' }] },
      { role: 'tool', tool_call_id: 'add' },
      { role: 'assistant', tool_calls: [{ id: 'add' }] },
      { role: 'tool', tool_call_id: 'add' }
    ])
  })

  it('keeps a full model URI as the user typed it', async () => {
    const { request } = await chat(yandex(), 'gpt://b1gsharedfolder/gpt-oss-120b/latest')

    expect(request.body.model).toBe('gpt://b1gsharedfolder/gpt-oss-120b/latest')
  })
})

describe('MWS GPT', () => {
  const mws = () => provider('mws', presetPath('mws'), 'invented project')

  it('puts the entered project into the address', async () => {
    listed = [{ id: 'glm-5.3' }, { id: 'bge-m3' }, { id: 'whisper-large-v3' }, { id: 'my-deployment' }]

    expect(await listing(mws())).toEqual([
      { id: 'glm-5.3', tools: true, context: 256_000 },
      { id: 'my-deployment', tools: false, context: undefined }
    ])
    expect(received[0].url).toBe('/projects/invented%20project/openai/v1/models')
  })

  it('names the output limit as MWS documents it and drops stop', async () => {
    const { request, toolCalls } = await chat(mws(), 'glm-5.3')

    expect(request.url).toBe('/projects/invented%20project/openai/v1/chat/completions')
    expect(request.body).toMatchObject({ model: 'glm-5.3', max_completion_tokens: 64, stream: true })
    expect(request.body).not.toHaveProperty('max_tokens')
    expect(request.body).not.toHaveProperty('stop')
    expect(request.body).not.toHaveProperty('reasoning_effort')
    expect(toolCalls).toMatchObject([{ toolName: 'add', input: { a: 1, b: 2 } }])
  })
})

describe('Cloud.ru', () => {
  it('reads the context window and skips models an agent cannot chat with', async () => {
    listed = [
      { id: 'openai/gpt-oss-120b', max_model_len: 131_072, metadata: { type: 'llm' } },
      { id: 'invented/chat-without-tools', max_model_len: 131_072, metadata: { type: 'llm' } },
      { id: 'invented/vectors-one', max_model_len: 8192, metadata: { type: 'Embedding' } },
      { id: 'BAAI/bge-reranker-v2-m3', max_model_len: 8192 },
      { id: 'deepseek-ai/DeepSeek-OCR-2' }
    ]

    expect(await listing(provider('cloudru', presetPath('cloudru')))).toEqual([
      { id: 'openai/gpt-oss-120b', tools: true, context: 131_072 },
      // Nothing says this one calls tools, so it is not claimed.
      { id: 'invented/chat-without-tools', tools: false, context: 131_072 }
    ])
  })

  it('sends max_completion_tokens', async () => {
    const { request } = await chat(provider('cloudru', presetPath('cloudru')), 'openai/gpt-oss-120b')

    expect(request.body).toMatchObject({ model: 'openai/gpt-oss-120b', max_completion_tokens: 64 })
    expect(request.body).not.toHaveProperty('max_tokens')
  })
})

describe('NeuralDeep', () => {
  it("reads the key's own context window and knows serving variants by their model", async () => {
    listed = [
      { id: 'qwen3.6-35b-a3b-noreason', limit: { context: 46_112 } },
      { id: 'e5-large', limit: { context: 512 } },
      { id: 'frida-decisions' },
      { id: 'qwen3-tts' }
    ]

    expect(await listing(provider('neuraldeep', presetPath('neuraldeep')))).toEqual([
      { id: 'qwen3.6-35b-a3b-noreason', tools: true, context: 46_112 }
    ])
  })

  it('keeps the plain OpenAI parameters', async () => {
    const { request, toolCalls } = await chat(provider('neuraldeep', presetPath('neuraldeep')), 'gpt-oss-120b')

    expect(request.url).toBe('/v1/chat/completions')
    expect(request.body).toMatchObject({ max_tokens: 64, stream_options: { include_usage: true } })
    expect(toolCalls).toMatchObject([{ toolName: 'add', input: { a: 1, b: 2 } }])
  })
})

describe('Just AI Caila', () => {
  it('adds no version to the adapter address', async () => {
    listed = [{ id: 'just-ai/openai-proxy/gpt-5.5' }]
    const justai = provider('justai', presetPath('justai'))

    expect(await listing(justai)).toEqual([{ id: 'just-ai/openai-proxy/gpt-5.5', tools: true, context: undefined }])
    const { request } = await chat(justai, 'just-ai/openai-proxy/gpt-5.5')

    expect(received[0].url).toBe('/api/adapters/openai/models')
    expect(request.url).toBe('/api/adapters/openai/chat/completions')
  })
})

describe('a provider that needs a folder or project', () => {
  it.each(['yandex', 'mws'])('asks for it before any request of %s', async (id) => {
    const incomplete = provider(id, presetPath(id))

    await expect(listModels(incomplete, undefined, { throwOnError: true })).rejects.toThrow(incomplete.name)
    const failure = await chat(incomplete, 'm').catch((error: Error) => error)
    expect(classifyFailure(failure, 'model')).toBe('provider_setup')
    expect(received).toEqual([])
  })
})
