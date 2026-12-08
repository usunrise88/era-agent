# Agent Note: Explain an unusable default model in the chat composer

Status: implemented

English | [中文](2026-11-29-unavailable-default-model-reason.zh.md)

## Problem

After Dialogist provisioning, chat reported "Please select a model" even though `chat.default_model_id` pointed at the provisioned model. The composer only knew the model record was absent, so three different states collapsed into one message: the organization's AI Gateway disabled (provider `isEnabled: false`), the model switched off in provider settings, and the model row never created because provisioning failed. None of them is a request to choose a model — the user already chose one — and 0.3.1 wrote no provisioning log line at all, so the cause could not be identified from a user's log file.

The dispatches also misread one input: the gateway reports the default model as `qwen3.6`, an alias that still serves Qwen 3.8 27B, while the app shipped a frozen constant `qwen-3.8-27b`. Provisioning created the model the gateway named, but the preference and every Assistant kept the frozen id, and `isReplaceableDefaultModelId` only rewrote empty or CherryAI/Cherry Cloud ids. An upgraded install therefore held a preference pointing at a model that provisioning never created — the second, independent cause of the same message, and the one that survives a correct gateway response.

## Decision

Provisioning now logs the shape of each response (profile keys, active-org presence, gateway usability, default model, Atlas and MCP flags — never credentials) and warns when the gateway returns no base URL. After the sync transaction it logs the persisted provider and model `isEnabled` flags plus the default, quick, and translate model preferences. A renderer helper, `resolveUnavailableModelReason`, names exactly one cause — disabled provider, disabled model, or missing model row — and the composer and the top-bar selector show it in place of the "select a model" prompt. A provider that has not loaded stays silent rather than being reported as disabled, and a pending model lookup is never a cause.

The gateway wording is reserved for the managed provider. Reporting that the organization's AI Gateway is off because an unrelated third-party provider is disabled would send the user to the wrong place, so other vendors get a generic "provider is turned off" sentence.

The gateway now owns the default model id. `DIALOGIST_DEFAULT_MODEL_ID` (`qwen3.6` here, `qwen4-35b-a3b` since [the Qwen 4 preset](2026-12-08-era-qwen4-model-preset.md)) is used only when a response carries no usable `default_model`; the live value comes from provisioning. Stored defaults follow it: `isReplaceableDefaultModelId` treats any Dialogist id that is not the reported one as replaceable, so an upgraded install moves off `dialogist::qwen-3.8-27b` on its next refresh instead of keeping a model the gateway never created. Preferences, Assistant rows, and the model row all move together in the same write transaction. A display-name map keeps the alias out of the UI — `qwen3.6` and the retired `qwen-3.8-27b` both render as "Qwen 3.8 27B", and an unknown id falls back to itself so a future gateway model still appears. The reported row's name and group are rewritten on every sync, which repairs rows written while the alias had no mapping. Dialogist rows the gateway no longer reports are marked `isHidden`, not deleted: message history holds a foreign key to `user_model`, and hiding removes the duplicate from the picker without orphaning history.

## Alternatives considered

- Baking the explanation into a single message with a "contact your administrator" tail loses the distinction between a provisioning failure the user can fix by refreshing and a switch only an administrator can flip.
- Reading the reason from the send-time error surfaced the failure only after a request, which the composer blocks before it is sent.
- Treating an unloaded provider list as "provider disabled" would blame the gateway during the first render of every conversation.
- Deleting the stale Dialogist row instead of hiding it would cascade to Assistant `modelId` (`ON DELETE SET NULL`) and wipe `message.modelId`, destroying the record of which model produced history that the user may still be reading.
- Keying the display name off the provider instead of a per-id map would show "Qwen 3.8 27B" for every gateway model, including ones the admin enables later.

## Consequences

The composer's post-provisioning state is self-describing: three distinct sentences replace one misleading prompt. Diagnosis depends on the provider list already loaded for the composer, so a provider excluded from that list stays undiagnosed instead of being guessed. Support can now read the provisioning shape, the persisted enable flags, and the preference values from the log without a reproduction. An upgraded install heals on its next provisioning refresh rather than requiring a reinstall, and the user keeps any third-party default they chose because only Dialogist and CherryAI/Cherry Cloud ids are replaced. The stale row stays in the database, so a sync followed by a rollback leaves a hidden row behind; the next sync re-reports it.

## Verification

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`: a blank gateway base URL disables the provider, keeps the last known URL, and warns with the gateway flag; a stored `dialogist::qwen-3.8-27b` preference and Assistant move to `dialogist::qwen3.6`, the new row is named "Qwen 3.8 27B", and the stale row is hidden; a third-party default is left alone.
- Regression — `src/shared/data/presets/__tests__/dialogist.test.ts`: the alias and the retired id both resolve to "Qwen 3.8 27B", an unknown id resolves to itself, and the fallback constant resolves to the display name.
- Regression — `src/renderer/utils/model/__tests__/unavailable.test.ts`: each cause resolves from provider and model flags, an unloaded provider and a pending lookup stay silent, and only the managed provider gets the gateway wording.
- Regression — `src/renderer/components/composer/variants/__tests__/ChatComposer.test.tsx`: the composer shows the disabled gateway, the generic provider, the disabled model, and the missing-model sentences, and keeps the plain prompt while the model loads.
