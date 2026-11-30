# Agent Note: Mention Dialogist objects as `@type:name`

Status: implemented

English | [中文](2026-11-30-dialogist-mentions.zh.md)

## Problem

A person asking an Agent about a knowledge base, robot, dialog agent or tool had to type its name by hand. The model then had to search for it, guess which tool reads it, and could not tell namesakes apart; real organizations hold several objects with one name.

## Decision

**Types follow entities, not products.** `knowledge_base`, `robot`, `agent` (a Forge dialog agent) and `instrument` (a Forge tool). `robot` lists the Forge robots, whose ids the voice engine's session tools accept too.

**Two steps in the one `@` menu.** The Agent composer offers the types above its files and past sessions; picking one writes `@type:`, and the objects of that type follow. A typed query runs past a space only while some listed name still matches, so ordinary prose and file mentions behave as before. Namesakes get their creation time, then a number.

**The chip is a `reference` token.** Its label and prompt text are `@type:name`; the object's id travels only in the token id, `dialogist:<type>:<id>`. The message's composer snapshot already persists that, so drafts, the queue, editing and forks keep it without a new token kind or message part. Input history, which stores strings, records the chips beside each entry.

**The id is added for the model only.** When Main builds a user turn (`buildAgentUserContent` and the Claude Code content builder), it appends one line per mentioned object: type, label, id and the Dialogist tool call that reads it. The stored text keeps `@type:name`, so titles, search, copy and export never show an id.

**Lists come from the managed Dialogist server.** `DialogistEntityService` calls `atlas_kb_list`, `forge_robots_list`, `forge_agents_list` and `forge_tools_list`: the same connection, organization and rights as the Agent's own tools, and never an interactive sign-in. Answers are cached per person and organization: fresh for 30 seconds, then served while being asked again, for up to 10 minutes. The menu waits at most 8 seconds. A missing sign-in, right or connection is one disabled row that says which.

**Only an Agent with that server gets the types.** Any other Agent sees one row explaining it, since it could not read what was mentioned.

## Alternatives considered

- Calling product APIs directly: provisioning exposes no list API for Forge, and it would be a second authorization path that could disagree with the Agent's tools.
- Writing the id and the instruction into the message text, as knowledge-base chips do: the id would surface in session titles, search results and copied text.
- A new message part or token kind: every queue, edit and submission path would need to carry it, and an older build would reject the whole composer snapshot over an unknown kind.
- Allowing spaces in every `@` query: file mentions would keep the menu open across ordinary prose.

## Consequences

A name picked from a cached list may be up to 10 minutes old. The chat composer and Agents without the server offer no mentions, and a mention typed by hand or pasted as plain text carries no id. The menu shows 50 objects at a time; the rest are reached by typing part of a name or code.

## Verification

- Regression — `src/shared/ai/dialogist/__tests__/mention.test.ts` and `src/main/ai/runtime/__tests__/agentUserContent.test.ts`: list answers are read, unsafe ids rejected, and the model gets the id and tool call after the visible text.
- Regression — `src/main/enterprise/dialogist/__tests__/DialogistEntityService.test.ts`: statuses, caching, organization isolation, the wait limit.
- Regression — `src/renderer/enterprise/dialogist/__tests__/useDialogistMentions.test.tsx` and `mentionLifecycle.test.ts`: the two steps, whole chips, namesakes without ids, spaces, and survival through drafts, queue, editing and history.
- Regression — `src/shared/ai/__tests__/agentSessionFollowups.test.ts` and `src/renderer/components/QuickPanel/__tests__/view.test.tsx`: editing a queued follow-up keeps mentions; only an allowed query passes a space.
