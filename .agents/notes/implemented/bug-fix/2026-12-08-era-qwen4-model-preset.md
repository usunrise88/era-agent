# Agent Note: Era declares what its gateway's model can do

Status: implemented

English | [中文](2026-12-08-era-qwen4-model-preset.zh.md)

## Problem

The registry has no `dialogist` provider and provisioning reports only a model id and two limits, so the `qwen4-35b-a3b` row had no capabilities. The app showed no vision, offered no reasoning control and dropped an explicit "off", and an agent received an attached picture only as a file path.

## Decision

**Era's own preset describes the model** (`src/shared/data/presets/dialogist.ts`), with facts from [the model card](https://huggingface.co/Qwen/Qwen4-35B-A3B). The row inherits it through empty columns, so a provisioned limit or a user's setting still wins. An existing row adopts the preset on the next provisioning, losing only its empty columns.

**Reasoning goes through `chat_template_kwargs`.** Off and each level write `enable_thinking` and `reasoning_effort` together, because the chat template rejects a disagreement. An unchosen effort sends nothing, so the server's default applies.

**A vision model receives agent attachments inline** as well as by path. They are resized, and for Dialogist held under 768 KiB each, because every turn resends the history and the proxy caps a request body.

## Alternatives considered

- Reporting capabilities from Dialogist ID needs a server change and release before the app works.
- Writing capabilities into the row would freeze them there and be indistinguishable from the user's own choice.
- Sending a default effort would change behaviour for people who chose nothing.
- Leaving pictures to the `read` tool depends on the model deciding to call it.

## Consequences

- A model the gateway serves under another id has no preset until Era adds one.
- Video input is not declared. Messages to subagent threads carry no pictures.
- The server needs its `qwen4` tool and reasoning parsers; without the latter the reasoning arrives inside the answer.
- About thirteen large pictures fill the gateway's default 10 MiB request limit.
- Not verified against a live model.

## Verification

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`: an old row gains vision and reasoning while user settings stay, and each choice produces the intended request body.
- Regression — `src/main/ai/runtime/piDurable/PiDurableRuntimeConnection.test.ts`: an attached image reaches a vision model inline and a text model by path only.
- Regression — `packages/agent-runtime-pi-durable/tests/followups.test.ts`: a queued follow-up keeps its images.
