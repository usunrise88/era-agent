/**
 * A server that reuses tool call ids, checked on a loopback server through the real chat completions
 * adapter: every call gets its own id, and the server gets its own ids back.
 */
import { createServer, type Server } from 'node:http'

import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { jsonSchema, type ModelMessage, streamText, tool, wrapLanguageModel } from 'ai'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createUniqueToolCallIdsMiddleware } from '../uniqueToolCallIds'

const received: Array<{ messages: Array<{ tool_calls?: Array<{ id: string }>; tool_call_id?: string }> }> = []
let server: Server
let baseURL: string

// Two calls in one reply, both named after the function, as some servers stream them.
const twoCalls = [1, 2].map((a) => ({
  index: a - 1,
  id: 'add',
  type: 'function',
  function: { name: 'add', arguments: `{"a":${a}}` }
}))

beforeAll(async () => {
  server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => (raw += chunk))
    request.on('end', () => {
      received.push(JSON.parse(raw))
      const chunk = { id: 'x', choices: [{ index: 0, delta: { tool_calls: twoCalls }, finish_reason: 'tool_calls' }] }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseURL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`
})

afterAll(() => new Promise((resolve) => server.close(resolve)))

async function ask(providerId: string, messages: ModelMessage[]) {
  const result = streamText({
    model: wrapLanguageModel({
      model: createOpenAICompatible({ name: providerId, baseURL }).chatModel('invented-model'),
      middleware: createUniqueToolCallIdsMiddleware(providerId)
    }),
    messages,
    tools: {
      add: tool({ inputSchema: jsonSchema<{ a: number }>({ type: 'object', properties: { a: { type: 'number' } } }) })
    },
    maxRetries: 0
  })
  const started: string[] = []
  for await (const part of result.fullStream) if (part.type === 'tool-input-start') started.push(part.id)
  return { started, calls: await result.toolCalls }
}

const answered = (ids: string[]): ModelMessage[] => [
  { role: 'user', content: 'add' },
  {
    role: 'assistant',
    content: ids.map((toolCallId) => ({ type: 'tool-call' as const, toolCallId, toolName: 'add', input: {} }))
  },
  {
    role: 'tool',
    content: ids.map((toolCallId) => ({
      type: 'tool-result' as const,
      toolCallId,
      toolName: 'add',
      output: { type: 'text' as const, value: 'ok' }
    }))
  }
]

const sentIds = () => received.at(-1)!.messages.flatMap((m) => m.tool_calls?.map((call) => call.id) ?? [])

describe('unique tool call ids', () => {
  it('tells two calls with one id apart, across replies too', async () => {
    const first = await ask('invented-provider', [{ role: 'user', content: 'add' }])
    const second = await ask('invented-provider', [{ role: 'user', content: 'add' }])
    const ids = [...first.calls, ...second.calls].map((call) => call.toolCallId)

    expect(new Set(ids).size).toBe(4)
    // The streamed input belongs to the call it ends in.
    expect(first.started).toEqual(first.calls.map((call) => call.toolCallId))
    expect(first.calls.map((call) => call.input)).toEqual([{ a: 1 }, { a: 2 }])
  })

  it('sends the producing server its own ids, and another server unique ones', async () => {
    const { calls } = await ask('invented-provider', [{ role: 'user', content: 'add' }])
    const ids = calls.map((call) => call.toolCallId)

    await ask('invented-provider', answered(ids))
    expect(sentIds()).toEqual(['add', 'add'])

    // A server that did not produce them may reject a repeated id.
    await ask('another-provider', answered(ids))
    expect(sentIds()).toEqual(ids)
  })
})
