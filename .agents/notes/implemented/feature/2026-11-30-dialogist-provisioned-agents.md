# Agent Note: Give a provisioned organization its Dialogist and general Agents

Status: implemented

English | [中文](2026-11-30-dialogist-provisioned-agents.zh.md)

## Problem

A successful Dialogist provisioning left the user with only the built-in Agents. The 0.3.6 acceptance list asks for a Dialogist Agent connected to the managed Dialogist MCP server and a general Agent without it. The built-in assistant, listed as "Era Agent", already describes itself as the general-purpose Agent, so a separate general Agent would have duplicated it. Provisioning runs on every app start while signed in and on organization switch, so whatever creates the Dialogist Agent runs many times over the life of an install, including after the user has edited or deleted it.

A first attempt rolled back the whole provisioning transaction in tests. Main-process `t()` without an explicit language evaluates `app.getLocale()`, and the provisioning test replaced `electron` with an object that had only `net`, so localizing an Agent name inside the transaction threw and took the provider and model rows with it. Electron has that method, so the gap was in the test double, which now provides it.

## Decision

**Dialogist Agent.** `provisionDialogistAgentTx` runs inside the provisioning write transaction, only after the row for the response's `ai_gateway.default_model` has been ensured. A response without a usable gateway or default model creates nothing. Errors are not caught: the Agent commits or rolls back together with the model it points at. It is an ordinary user-owned Pi Durable Agent with no `builtin_role`, empty instructions, a name taken from the app language at creation, and one session, like the seeded built-in Agents.

The `app_state` marker `dialogist:provisionedAgent` is written with the Agent. A present marker means the Agent is never touched or created again, whatever happened to the row. The Agent also requires the managed server (name `@cherry/dialogist`, install source `builtin`). While that row is absent nothing is created or marked, so the Agent appears on a later provisioning. Installs that already signed in have no marker and receive it on their next provisioning.

**General Agent.** The Era build names the built-in assistant "General Agent" in the app language (`agent.builtin.cherry_assistant.general_name`). Fresh libraries are seeded with that name in the brand startup language, because seeding precedes preferences, and a built-in recreated at runtime takes the current app language. `EraGeneralAgentNameUpgradeSeeder` renames installed copies once, in the stored app language, and only while the name is one an Era release gave it: `Era Agent`, `Era Assistant`, `Era Ассистент`, `Cherry Assistant` or `Cherry 小助手`. Only the name changes: id, instructions, skills, model and history stay. Era Support, the app's own name and the Cherry build are untouched.

## Alternatives considered

- Creating a separate General Agent beside the built-in assistant gives users two indistinguishable general Agents, and an Agent already created on a user's machine cannot be withdrawn. The owner chose the rename.
- Renaming during provisioning would leave installs that have not signed in, and built-ins recreated later, under the old name.
- Reserving a `builtin_role` for the Dialogist Agent would make it a system identity with a packaged prompt and restore paths. The requirement is an Agent that the user owns.
- Recognizing an existing Dialogist Agent by name creates a duplicate after a rename.
- Treating the Agent row, trashed rows included, as the record forgets the deletion once the trash is purged.
- Creating the Dialogist Agent from a database seeder runs before any organization model exists.
- Creating it without the server and binding later cannot tell "not bound yet" from "the user removed it".

## Consequences

Deleting, renaming or editing the Dialogist Agent is permanent. The marker belongs to the install, so switching organization or account creates nothing new, and an install whose user removed the managed server gets the Agent only after installing the server again. Neither name follows a later language change. A user who had deliberately typed one of the old stock names is renamed that one time; a trashed built-in is renamed in place and stays in the trash.

The spoken name follows the listed one. In the Era build the packaged prompts and the "enable this skill" dialog put the General Agent name, in the current app language, where `{{brandAssistantName}}` stands, so the assistant introduces itself and Era Support refers to it by that name. It is the product's name for the role, not a user's own rename. Elsewhere the macro still reads "Era Assistant" or "Era Ассистент", which today means the default chat assistant that Era hides. The renderer holds its own copy of `agent.builtin.cherry_assistant.general_name` for the dialog; a test keeps it identical to Main's.

## Verification

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`: one Agent is added beside the built-ins on the provisioned model with the managed server; a later pass neither duplicates it nor undoes user edits; a trashed or purged Agent stays gone; a missing server or model still ends provisioning as ready and the Agent appears later.
- Regression — `src/main/data/db/seeding/seeders/__tests__/EraGeneralAgentNameUpgradeSeeder.test.ts`: each old stock name is renamed with every other field and the history kept; renamed, Support and user Agents are left alone; the rename happens once, never restores or recreates, applies to fresh and recreated built-ins, and skips the Cherry build.
- Regression — `src/main/ai/agents/builtin/__tests__/BuiltinAgentProvisioner.test.ts`, `src/main/ai/agents/prompt/buildAgentPrompt.test.ts` and `src/renderer/hooks/__tests__/useSkillLauncher.i18n.test.tsx`: the packaged prompts, the fallback prompt and the dialog use the listed name.
