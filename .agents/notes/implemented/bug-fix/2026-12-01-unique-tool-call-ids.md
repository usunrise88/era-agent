# Agent Note: Repeated tool call ids no longer break agents or loop requests

Status: implemented

English | [中文](2026-12-01-unique-tool-call-ids.zh.md)

## Problem

Some chat completions servers reuse tool call ids: YandexGPT uses the function name, local servers often a counter. Agent history keys tool parts and results by id. A second call with a repeated id failed the reply ("Agent session message part IDs must be unique"), and through the production gateway the second call and its result dropped out of history, so every later request was identical: the model asked for the same tool again, the tool ran again, and the app sent one request hundreds of times, each billed.

## Decision

**Ids are made unique at one point, closest to the model.** `uniqueToolCallIdsFeature` is the last AI SDK middleware of every chat completions request, so replay, compaction, the gateway adapters, agent runtimes and persistence only see unique ids. Every returned id is tagged, not only ids seen before: history can be compacted away, and persisted parts are keyed across the whole session.

**The producing server gets its own ids back.** The tag names the provider. History sent to that provider is restored; another provider receives the unique ids, because it may reject a repeat it did not produce.

**An agent cannot repeat one request without limit.** The internal gateway passes one conversation of an agent session to the provider at most twelve times, above the runtimes' own retries, and then answers 400. It does not depend on the cause. Ten minutes without that request resets the count.

## Alternatives considered

- Tagging only ids already present in the request: misses ids compacted out of history.
- Keying agent history by position instead of id: the id is the key across runtimes, approvals, results and storage.
- Restoring ids for every provider: a provider that requires unique ids would reject history from one that repeats them.
- A step limit per turn: would cut long legitimate agent runs and still allow dozens of identical requests.

## Consequences

- Stored tool call ids carry a suffix. Agents on other protocols receive them as they are.
- Replaces the Yandex-only rewrite of response streams.
- A session already holding repeated ids from before the fix keeps them; new calls no longer collide with them.
- Someone resending one agent request more than twelve times within ten minutes is stopped until they send something else.

## Verification

- Regression — `src/main/ai/runtime/pi/gatewayIntegration.test.ts`: through the production gateway and native Pi against a counting server, a reused id costs four requests and two tool runs, and one agent request reaches the provider at most twelve times.
- Regression — `src/main/ai/runtime/aiSdk/params/features/__tests__/uniqueToolCallIds.test.ts`: two calls with one id in one reply, and restoration only for the producing provider.
- Not checked against a real server.
