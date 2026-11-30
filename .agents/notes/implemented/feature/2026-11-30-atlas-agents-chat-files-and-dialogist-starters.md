# Agent Note: Reach knowledge bases from both sides and start a Dialogist chat

Status: implemented

English | [中文](2026-11-30-atlas-agents-chat-files-and-dialogist-starters.zh.md)

## Problem

A knowledge base could be bound to an Agent only from the Agent's settings, so someone looking at a base could not tell or change who searches it. A file in a chat could only be sent with a message; getting it into a base meant picking it again on the knowledge page, where the accepted formats and size were learned from a failure. An empty chat of the provisioned Dialogist Agent gave no idea what it could be asked.

## Decision

**Connect from the base.** "Connect to Agent" on the knowledge page lists the Agents with a checkbox each, saved as it changes through the ordinary Agent update of `knowledgeBaseIds`. The General Agent is shown ticked and locked, because it searches every base without a binding; the sealed Support and Doctor Agents are not listed.

**An update checks only the bases it adds.** The Atlas visibility check on Agent update now skips bases already bound. Before, one bound base that had been deleted, or belonged to another organization, refused every later change of the bindings, including removing a different one.

**Chat files stay attached and can also go to a base.** While the Agent composer holds a file with a path, and Atlas is available, a strip offers "Add to knowledge base". The dialog states the accepted formats and the size limit from `/me`, and leaves out the files they rule out. Each file is sent separately through `AtlasKnowledgeService.uploadFileSources`.

**Progress is read from the base's sources.** Accepted source ids and states are kept per session in the renderer memory cache, so they outlast the composer. One poll per base lists its newest sources; a file is indexing until all of its sources settle, which covers an archive that becomes many. A refusal and an indexing error show the server's own words.

**Starter questions follow the connection's tools.** Main answers `dialogist.starters.list` only for the Agent that provisioning created, only while it keeps the managed server, and only while signed in. Each question names the read tool that answers it; the MCP server lists only what the connection has the rights for. Up to six are taken in turn from each product. Picking one fills the composer and does not send it. The renderer asks again when the managed server becomes connected, since the first answer after a sign-in may precede it.

## Alternatives considered

- A separate endpoint to bind a base to many Agents would duplicate the Agent update and its checks.
- Asking "attach or add to a base" on every drop would slow the ordinary case, and choosing the base instead of attaching would silently take a file out of the message.
- One upload request for all files: a zip returns several items, so answers could not be matched back to files, and one refused file would fail the rest.
- `GET /jobs/{id}` would need a new client call; the source list already carries state and error per source.
- Choosing questions by the provisioning product list would describe what the organization has, not what this connection may read.
- Offering questions to every Agent with the Dialogist server would put them into Agents made for other work; recognizing the Agent by name breaks on a rename.

## Consequences

A file added to a base is also sent with the message unless its chip is removed. Progress is lost with the window, and indexing is only polled while a composer of that session is shown; the base page remains the record. A source past the newest 500 of its base reads as unfinished. A person who deleted the provisioned Agent and made their own gets no starter questions. Opening an empty Dialogist chat while the server is unreachable counts toward the MCP client's connection attempts, as the `@` menu does.

## Verification

- Regression — `src/renderer/enterprise/atlas/__tests__/AtlasAgentsDialog.test.tsx`: bound Agents are ticked, a change keeps the other bindings, system Agents are locked or hidden.
- Regression — `src/main/data/api/handlers/__tests__/agents.test.ts`: only added bases are checked.
- Regression — `src/renderer/enterprise/atlas/__tests__/ChatKnowledgeUpload.test.tsx`: limits are shown, ruled-out files are not sent, indexing reaches ready, refusals and indexing errors are shown, an archive settles as one file.
- Regression — `src/shared/ai/dialogist/__tests__/starters.test.ts` and `src/main/enterprise/dialogist/__tests__/dialogistStarters.test.ts`: questions follow the listed tools; other Agents, signed-out and disabled tools get none.
- Regression — `src/renderer/enterprise/dialogist/__tests__/DialogistStarters.test.tsx`: picking a question fills that conversation's composer.
