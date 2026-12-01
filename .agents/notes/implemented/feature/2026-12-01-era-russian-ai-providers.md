# Agent Note: Era ships the Russian AI providers

Status: implemented

English | [中文](2026-12-01-era-russian-ai-providers.zh.md)

## Problem

Era is a Russian-market product whose users could reach Russian model hosts only by building a custom provider: assembling the address by hand, guessing which parameters the host rejects, and learning from a failed agent run that a model cannot call tools. Yandex AI Studio needs a cloud folder in the model id and a header; MWS GPT needs a project inside the address.

## Decision

**Five presets in the provider registry.** `yandex`, `mws`, `cloudru`, `neuraldeep` and `justai`, with keys the user enters and Dialogist does not manage. An Era-only seeder places them after Dialogist once. They have no brand icon: the avatar is a letter. GigaChat is not added, by the owner's instruction.

**The folder or project is a field of its own.** `providerSettings.projectId`, asked for in settings and in the setup wizard. The MWS preset address keeps `{project}`, replaced at request time; Yandex model ids stay `<model>/<version>` and become `gpt://<folder>/…` in the request body, so changing the folder leaves model rows valid. A request without it fails before it is sent, and the failure card names the field.

**Send only what a host documents.** `max_completion_tokens` for MWS and Cloud.ru; no `stop` for MWS; no `stream_options` and only `auto`/`none` tool choice for Yandex. Reasoning effort is sent only when the user picks one, and not at all to Cloud.ru and Just AI. The Caila adapter address takes no `/v1`.

**Yandex tool call ids are made unique.** YandexGPT uses the function name as the id; a second call of a tool then failed the agent turn and the app repeated the model request hundreds of times. `src/main/ai/provider/yandex.ts` tags such ids in the response and restores them in the request.

**Model lists come from each host.** Only chat models are kept. Context windows come from the list where it has them and from the documentation for Yandex and MWS. A model gets the tools capability from the catalog or from the host's documentation; one without it is marked "Tools unconfirmed" rather than hidden.

**This metadata lives in app code, not in `provider-models.json`.** A downloaded catalog snapshot replaces that file.

## Alternatives considered

- Registry model overrides: the remote catalog update would erase them in a packaged build.
- Storing the full `gpt://` URI as the model id: stale after a folder change, and `//` in ids travels through DataApi paths.
- Building the MWS address in code from a bare host: the user could not see where the project goes.
- Hiding models without confirmed tool calling: the lists say too little to be sure they lack it.
- Making tool call ids unique for every provider in the gateway: a change to all providers that needs its own decision.

## Consequences

- Documented facts (parameter names, context windows, Yandex tool models) go stale with the hosts' documentation; a user can correct a model's capabilities and window in its settings.
- Yandex reports no token usage while streaming, so context use there is an estimate.
- Only chat models are listed; embeddings, rerank, speech and image models of these hosts are not wired.
- Code tools, hidden in Era, read the address without filling `{project}`.
- Nothing was checked against the real services.

## Verification

- Regression — `src/main/ai/provider/__tests__/russianProviders.integration.test.ts`: addresses, headers, parameters, listing facts, repeated Yandex ids and the missing folder on a loopback server.
- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`: provisioning leaves these providers, their models and an agent on them untouched.
- Regression — `reportSecrets.test.ts`: the five providers' keys and Yandex and MWS key shapes stay out of the report archive.
- Regression — `failure.test.ts`, `toast.test.ts`, `ProviderApiSetupDialog.test.tsx`, `russianProviderOrderSeeder.test.ts`.
- Live, Linux under xvfb with a fake of all five addresses in an isolated network namespace: setup, key check, an agent tool call per provider, the failure messages and provisioning against a fake Dialogist ID.
