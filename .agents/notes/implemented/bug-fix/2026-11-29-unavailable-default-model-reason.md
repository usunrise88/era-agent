# Agent Note: Explain an unusable default model in the chat composer

Status: implemented

English | [中文](2026-11-29-unavailable-default-model-reason.zh.md)

## Problem

After Dialogist provisioning, chat reported "Please select a model" even though `chat.default_model_id` pointed at the provisioned model. The composer only knew the model record was absent, so three different states collapsed into one message: the organization's AI Gateway disabled (provider `isEnabled: false`), the model switched off in provider settings, and the model row never created because provisioning failed. None of them is a request to choose a model — the user already chose one — and 0.3.1 wrote no provisioning log line at all, so the cause could not be identified from a user's log file.

## Decision

Provisioning now logs the shape of each response (profile keys, active-org presence, gateway usability, default model, Atlas and MCP flags — never credentials) and warns when the gateway returns no base URL. After the sync transaction it logs the persisted provider and model `isEnabled` flags plus the default, quick, and translate model preferences. A renderer helper, `resolveUnavailableModelReason`, names exactly one cause — disabled provider, disabled model, or missing model row — and the composer and the top-bar selector show it in place of the "select a model" prompt. A provider that has not loaded stays silent rather than being reported as disabled, and a pending model lookup is never a cause.

The gateway wording is reserved for the managed provider. Reporting that the organization's AI Gateway is off because an unrelated third-party provider is disabled would send the user to the wrong place, so other vendors get a generic "provider is turned off" sentence.

## Alternatives considered

- Baking the explanation into a single message with a "contact your administrator" tail loses the distinction between a provisioning failure the user can fix by refreshing and a switch only an administrator can flip.
- Reading the reason from the send-time error surfaced the failure only after a request, which the composer blocks before it is sent.
- Treating an unloaded provider list as "provider disabled" would blame the gateway during the first render of every conversation.

## Consequences

The composer's post-provisioning state is self-describing: three distinct sentences replace one misleading prompt. Diagnosis depends on the provider list already loaded for the composer, so a provider excluded from that list stays undiagnosed instead of being guessed. Support can now read the provisioning shape, the persisted enable flags, and the preference values from the log without a reproduction.

## Verification

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`: a blank gateway base URL disables the provider, keeps the last known URL, and warns with the gateway flag.
- Regression — `src/renderer/utils/model/__tests__/unavailable.test.ts`: each cause resolves from provider and model flags, an unloaded provider and a pending lookup stay silent, and only the managed provider gets the gateway wording.
- Regression — `src/renderer/components/composer/variants/__tests__/ChatComposer.test.tsx`: the composer shows the disabled gateway, the generic provider, the disabled model, and the missing-model sentences, and keeps the plain prompt while the model loads.
