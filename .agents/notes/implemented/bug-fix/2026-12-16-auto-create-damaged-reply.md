# Agent Note: Read a damaged auto-create reply and ask once more

Status: implemented

English | [中文](2026-12-16-auto-create-damaged-reply.zh.md)

## Problem

"Create automatically" in the agent wizard showed "Couldn't configure automatically. Try again or use manual creation." for a user whose default model was a small Qwen served through the gateway. The log held one `generateText started` per press and nothing else, so the model's reply, and why it was refused, was unknown.

That message means the reply was not usable: `parseAutoConfigDraft` found no JSON object with a non-empty `name` and `prompt`. The old reader took the text from the first `{` to the last `}` and called `JSON.parse` on it, so any of these refused the whole reply: a raw line break inside the prompt, an unescaped double quote, a comma after the last field, braces in the text around a code fence, a `<thinking>` block, or a reply cut off by the output limit. An empty reply gave the same message. The reply of the reported failure was never logged, so which of these happened is not known.

## Decision

The reply is read in three steps, and the first complete result with a name and a prompt wins:

1. A leading `<think>` / `<thinking>` block is dropped (a block that never closes leaves nothing).
2. Every `{"` in the reply is tried as the start of a JSON object. The object is repaired before parsing: raw control characters inside strings are escaped and a comma before a closing bracket is removed. Text around the object, braces included, is ignored.
3. If no object parses, the fields are read one by one. A string value ends where the next known field starts, so an unescaped quote needs no escape, and a value cut off by the output limit keeps what was written.

The checks after reading are unchanged: ids missing from the catalogs are dropped, `bypassPermissions` is never accepted, and a missing or unsupported permission mode becomes the runtime's create default.

`useResourceAutoConfigure().generate` asks again once when the reply cannot be read, with the same request, the same cancellation and inside the wizard's single 60-second limit. The working view stays up and its progress is cleared. A failed request, a timeout and a cancellation are not retried. After the second unreadable reply `generate` returns `null` and the wizard shows the same message as before.

Each unreadable reply is logged as a renderer `warn` (it reaches `app.log` next to the main-process lines) with the attempt number, the reply's length, the finish reason, and its first and last 300 characters, never the whole reply. `ai.text.generate` now returns the finish reason, and `fetchGenerate` hands it to an optional `onFinishReason` callback.

## Alternatives considered

- A retry that adds a reminder to the request, or sends the bad reply back, was left out: a plain retry is the smallest change, and the new log line will show whether a smarter one is needed.
- Treating a reply cut off by the output limit as a failure was rejected: the agent is created with the prompt that was written and the user can edit it.
- JSON mode or structured output would remove the problem at its source, but `ai.text.generate` has no response format. If the log shows malformed replies are still common, that is the upstream change to make.

## Consequences

A cut-off reply creates an agent whose prompt ends mid-sentence, and the choices that came after the cut (permission mode, tools) take their defaults; for a Pi agent the default permission mode is `auto`, not `default`. A reply that is otherwise garbage but holds a `"name"` and a `"prompt"` string is accepted. One press can make two model requests, so a slow model reaches the 60-second timeout sooner. A log line can hold up to 600 characters of a reply, which may repeat part of what the user asked for. A leading `<think>` block never reaches this code for Qwen models, because the main process already moves it into reasoning; step 1 covers other tags and models.

## Verification

- Regression — `src/renderer/utils/resourceCatalog/__tests__/autoConfigure.test.ts`: raw line breaks, unescaped quotes, a fenced object with braces in the text around it, a trailing comma, a `<think>` block with braces and an upper-case `<THINK>` tag, and a reply cut off inside the prompt (also mid-escape) are read; invented ids and `bypassPermissions` are still refused in the loose path; a cut before the prompt, a reply cut off while reasoning, a name without a prompt and an empty reply are still rejected.
- Regression — `src/renderer/hooks/resourceCatalog/__tests__/useResourceAutoConfigure.test.ts`: one retry with the same request and signal, none after a readable reply or a failed request, exactly two requests before `null`, progress cleared before the second reply, and the log line (attempt, length, finish reason, only the two ends, empty reply) without failing.
- Regression — `src/renderer/utils/__tests__/aiGeneration.test.ts` and `src/shared/ipc/schemas/__tests__/aiTextGenerate.test.ts`: the finish reason reaches the caller and survives the IPC output schema.
- Live — the built app, signed into a loopback-only fake gateway whose model answered with each damaged reply: before the change every case except a leading `<think>` block (already handled in the main process) showed the message above and logged nothing; after it, those replies created the agent, a first unreadable reply was retried into an agent, two unreadable replies showed the message after exactly two requests, and the warning with the finish reason `length` and both excerpts appeared in `app.log`.
