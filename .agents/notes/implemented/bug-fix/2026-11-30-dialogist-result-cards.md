# Agent Note: Draw Dialogist result cards from the whole answer, outside the tool history

Status: implemented

English | [中文](2026-11-30-dialogist-result-cards.zh.md)

## Problem

Agents showed no Dialogist result card at all. They run on the Durable runtime, whose projection turns an MCP result into parsed JSON or plain text without `content`, while the card looked for a text block inside `content`. The earlier tests exercised only the parser, so nothing failed.

Reading the projected output instead would not have been enough. The text a model receives is cut at 16 KB, after which large JSON no longer parses. The app bridge appends the structured value as a second text when it differs from the server's text, so a list answer arrives as two JSON documents. A part over the transport limit is deferred, and a `codemode` script drops a nested result over 64 KB. The card was also drawn inside the tool block, which collapses once the turn ends; it was chosen by tool name prefix rather than by server; its sources were not links; and state tone was matched by substring, so `inactive` and `incomplete` read as success.

## Decision

The Durable MCP bridge builds a card view model in Main from the whole structured result, only for a successful call to the managed server (`installSource: builtin`, name `@cherry/dialogist`). The model is versioned (`v: 1`), capped at 16 KB, holds names rather than ids, and never throws. Which calls get a card, and where a card opens, is decided in [Dialogist business cards](../feature/2026-12-01-dialogist-business-cards.md); a shape the builder does not know gets no card.

The card travels in the tool result's `details.dialogistCard` and ends up in `resultProviderMetadata.cherry.dialogistCard`. The tool `output` is unchanged, so the model reads the same bytes and history replay is unaffected. The transport projection keeps the card when it archives the rest of an oversized part. A managed-server call without a card has no `details`: a second copy of the structured result would push a large `codemode` result over the limit that keeps it.

The renderer draws cards between the work steps and the answer text, so they are visible without opening anything; arguments and the raw answer stay in each call's tool block. The gate is the configured server, never the tool name. A part without a stored card (another runtime, an older message) builds one from the response it still carries; an answer that was cut off draws none.

State words map one by one to a tone; an unknown word is shown neutrally.

A Prism query answers with column ids only, and a journal conversation names its robot by id. Their names for people come from Prism's catalog: from the model's own `prism_catalog` call when there was one, otherwise the bridge calls `prism_catalog` once, with a five-second limit, while drawing a `prism_query` or `prism_conversation_get` result. A failure is logged, the columns keep names read from their ids and the robot is left out.

## Alternatives considered

- Parsing the model-facing output in the renderer loses every large answer to the 16 KB cut, deferral or the `codemode` limit.
- Storing the whole structured result on the part pushes unbounded payloads into persisted messages and across the process boundary.
- Putting the card in `output` would replay it to the model on every later turn.
- Raising the model text bound spends context on every call to fix a display problem.
- Choosing by tool name would give another server's `atlas_search` a card.
- Auto-expanding the tool block floods the history with arguments and JSON and still hides cards inside a collapsed turn.
- A translation table of Prism measure ids in the app would drift from the product's own names.

## Consequences

Persisted messages gain `resultProviderMetadata.cherry.dialogistCard`. A stored card of a version the app cannot read is ignored in favor of the response. A card is a snapshot of the call: improving a view does not redraw stored cards.

Drawing statistics or a journal conversation can add one read-only `prism_catalog` call that the model did not make. The Claude Code runtime and the assistant chat store no card, so they draw from the response only, without catalog names.

Views follow the products' field names. A renamed field disappears from the card rather than failing, and an unrecognized answer has no card. A product link appears only when provisioning gave that product a URL.

## Verification

- Regression — `src/main/ai/runtime/piDurable/PiDurableRuntimeConnection.test.ts`: cards survive the real runtime for direct calls, `codemode` calls and a cut answer; another server's same-named tool gets none; the model's content carries no card.
- Regression — `src/main/utils/__tests__/messageOutputProjection.test.ts`: an archived part keeps its card.
- Regression — `src/shared/ai/dialogist/__tests__/buildCard.test.ts`: each shape draws its view without ids, stays within the size limit, and no payload throws.
- Regression — `src/renderer/components/chat/messages/tools/mcp/dialogist/__tests__/DialogistCards.test.tsx`: the server gate, states, folding, links and the fallback for a missing card.
- Regression — `src/renderer/components/chat/messages/blocks/__tests__/MessagePartsRenderer.test.tsx`: a card is visible while the tool history stays collapsed.
- Regression — `src/renderer/components/chat/messages/tools/mcp/dialogist/__tests__/dialogistContrast.test.ts`: card text and status badges hold 4.5:1 in both Era themes.
