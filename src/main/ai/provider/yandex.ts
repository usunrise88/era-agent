/**
 * Yandex AI Studio's chat completions: the folder in the model URI, and unique tool call ids.
 *
 * YandexGPT uses the function's name as the call id (seen in recordings in Yandex's own SDK),
 * so a second call of a tool repeats an id that agent history needs to be unique. Such ids are
 * tagged on the way in and restored on the way out, so Yandex sees what it sent.
 */
import { randomUUID } from 'node:crypto'

type RequestBody = Record<string, unknown>
type ToolCall = { id?: string; function?: { name?: string } }
type Choice = { delta?: { tool_calls?: ToolCall[] }; message?: { tool_calls?: ToolCall[] } }
type Message = { tool_calls?: ToolCall[]; tool_call_id?: string }

const TAGGED_CALL_ID = /^(.+)_era[0-9a-f]{8}$/
const restoreCallId = (id: string | undefined) => id?.replace(TAGGED_CALL_ID, '$1')

function restoreCallIds(message: Message): Message {
  return {
    ...message,
    ...(message.tool_calls && {
      tool_calls: message.tool_calls.map((call) => ({ ...call, id: restoreCallId(call.id) }))
    }),
    ...(message.tool_call_id && { tool_call_id: restoreCallId(message.tool_call_id) })
  }
}

export function toYandexRequestBody(folderId: string) {
  return (body: RequestBody): RequestBody => {
    const model = String(body.model)
    return {
      ...body,
      // A full URI typed by the user is kept.
      model: model.includes('://') ? model : `gpt://${folderId}/${model}`,
      messages: (body.messages as Message[]).map(restoreCallIds),
      // Yandex accepts `auto` and `none` only.
      ...(body.tool_choice !== undefined && body.tool_choice !== 'none' && { tool_choice: 'auto' })
    }
  }
}

/** Tags the ids of one completion or stream chunk in place; true when it changed any. */
function tagCallIds(completion: { choices?: Choice[] }): boolean {
  let changed = false
  for (const choice of completion.choices ?? []) {
    for (const call of (choice.delta ?? choice.message)?.tool_calls ?? []) {
      if (!call.id || call.id !== call.function?.name) continue
      call.id = `${call.id}_era${randomUUID().slice(0, 8)}`
      changed = true
    }
  }
  return changed
}

/** Anything unreadable is passed on untouched, for the adapter to report. */
function tagJson(text: string): string {
  try {
    const parsed = JSON.parse(text)
    return tagCallIds(parsed) ? JSON.stringify(parsed) : text
  } catch {
    return text
  }
}

const tagEventLine = (line: string) =>
  line.startsWith('data:') && line.includes('"tool_calls"') ? `data: ${tagJson(line.slice(5).trim())}` : line

function tagEventStream(): TransformStream<string, string> {
  let rest = ''
  return new TransformStream({
    transform(chunk, controller) {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()!
      for (const line of lines) controller.enqueue(`${tagEventLine(line)}\n`)
    },
    flush(controller) {
      if (rest) controller.enqueue(tagEventLine(rest))
    }
  })
}

export async function tagYandexToolCallIds(response: Response): Promise<Response> {
  if (!response.ok || !response.body) return response

  const headers = new Headers(response.headers)
  headers.delete('content-encoding')
  headers.delete('content-length')

  const body = headers.get('content-type')?.includes('text/event-stream')
    ? response.body
        .pipeThrough(new TextDecoderStream())
        .pipeThrough(tagEventStream())
        .pipeThrough(new TextEncoderStream())
    : tagJson(await response.text())

  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}
