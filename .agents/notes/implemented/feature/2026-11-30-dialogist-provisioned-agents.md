# Agent Note: Give a provisioned organization its two Agents

Status: implemented

English | [中文](2026-11-30-dialogist-provisioned-agents.zh.md)

## Problem

A successful Dialogist provisioning left the user with only the built-in Agents. The 0.3.6 acceptance list asks for two more: a Dialogist Agent connected to the managed Dialogist MCP server, and a general Agent without it. Provisioning runs on every app start while signed in and on organization switch, so whatever creates them runs many times over the life of an install, including after the user has edited or deleted them.

A first attempt rolled back the whole provisioning transaction in tests. Main-process `t()` always evaluates `app.getLocale()`, and the provisioning test replaced `electron` with an object that had only `net`, so localizing an Agent name inside the transaction threw and took the provider and model rows with it. Electron has that method, so the gap was in the test double, which now provides it.

## Decision

`provisionDialogistAgentsTx` runs inside the provisioning write transaction, only after the row for the response's `ai_gateway.default_model` has been ensured. A response without a usable gateway or default model creates nothing. Errors are not caught: the Agents commit or roll back together with the model they point at.

Both are ordinary user-owned Pi Durable Agents. They carry no `builtin_role`, have empty instructions, and take their name from the app language at the moment of creation. Each gets one session, like the seeded built-in Agents.

Each Agent has its own `app_state` marker, `dialogist:provisionedAgent:dialogist` and `dialogist:provisionedAgent:general`, written with the Agent. A present marker means the Agent is never touched or created again, whatever happened to the row. The Dialogist Agent also requires the managed server (name `@cherry/dialogist`, install source `builtin`). While that row is absent the Agent is skipped and left unmarked, so it appears on a later provisioning once the server is installed. Installs that already signed in have no markers and receive the Agents on their next provisioning.

## Alternatives considered

- Reserving a `builtin_role` for each would make them system identities with packaged prompts and restore paths. The requirement is two starting Agents that the user owns.
- Recognizing an existing Agent by name creates a duplicate after a rename.
- Treating the Agent row, trashed rows included, as the record forgets the deletion once the trash is purged.
- A database seeder runs before any organization model exists.
- Creating the Dialogist Agent without the server and binding it later cannot tell "not bound yet" from "the user removed it".
- Counting the built-in Era Agent, which already describes itself as general-purpose, as the general Agent would avoid two similar Agents. Both are created because the acceptance item names two. The owner has not yet confirmed this; dropping the `general` entry and its locale key before release reverses it.

## Consequences

Deleting, renaming or editing either Agent is permanent. The markers belong to the install, so switching organization or account creates nothing new. Names do not follow a later language change. The model keeps following the provisioning repair that already applies to every Agent: a retired Dialogist model or an empty model slot is moved to the current default, and a third-party model is left alone. An install whose user removed the managed server gets only the general Agent until the server is installed again.

## Verification

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`: both Agents are added beside the built-ins on the provisioned model with the managed server on the Dialogist one only; a later pass neither duplicates them nor undoes user edits; trashed and purged Agents stay gone; a missing server or model still ends provisioning as ready and the missing Agents appear later.
