# Agent Note: Dialogist cards only for business results, each opening its object

Status: implemented

English | [中文](2026-12-01-dialogist-business-cards.zh.md)

## Problem

Every successful call to the managed Dialogist server drew a card, and so did every failed and running one. Reference lists, catalog entries and the working steps of a test conversation filled the answer with "Result" cards of field names, empty statistics and request errors. A card's link and the linked row titles went to the product's front page, or nowhere.

## Decision

**A card is opted in per tool.** One table in `src/shared/ai/dialogist/buildCard.ts` lists the calls that get a card: answers a person acts on, and objects a call made. Every other tool, including ones the server adds later, stays the plain line of the tool history. There is no neutral view. Saving over an existing dashboard is a change, so only a new one is shown.

**Nothing to say means no card.** A failed or running call, an unexpected or cut-off payload, an empty list, a period without data and zero usage draw nothing.

**The renderer applies today's table to saved messages.** The tool name and arguments decide first, so a card an earlier version stored for another tool is not drawn. Views and blocks that no longer exist fail the card schema, and the card is built again from the stored response.

**A card keeps a path, not an address.** Main stores a page relative to the product (`/agents/<id>`), built from ids in the answer or the call arguments, each encoded as one segment. The renderer joins it to the product address of the current provisioning and refuses a result that leaves that origin or is normalized to anything else. A card without a path opens the product.

**The arrow opens, the name is text.** The header opens the object, else the list, else the product. A list entry with a page of its own has the same arrow at its right edge. Numbered sources of an answer stay links.

## Alternatives considered

- A list of excluded tools would draw a card for every tool the server adds next, which is the noise this removes.
- Hiding only errors and empty results would leave test conversations and reference lists.
- Storing full addresses would keep pointing at the previous organization's host after a switch.
- Rewriting stored messages would need a data migration for a display rule.

## Consequences

- A new server tool is invisible as a card until it is added to the table.
- `resultProviderMetadata.cherry.dialogistCard` gains `path` and `created`. Cards stored before have neither, so their rows have no arrow and their header opens the product.
- Paths follow the products' web routes; a renamed route lands on the product's not-found page.
- Polygon has no page for one scenario or suite and SecondChain none for a robot, so those rows have no arrow.

## Verification

- Regression — `src/shared/ai/dialogist/__tests__/buildCard.test.ts`: the view and page of every card tool, creations, tools that stay a line, empty and broken answers, and the paths refused.
- Regression — `src/renderer/components/chat/messages/tools/mcp/dialogist/__tests__/DialogistCards.test.tsx`: header and row links, labels, the organization's current address, saved older cards, errors and running calls.
- Regression — `src/main/ai/runtime/piDurable/PiDurableRuntimeConnection.test.ts`: the same rules through the real runtime for direct and `codemode` calls.
