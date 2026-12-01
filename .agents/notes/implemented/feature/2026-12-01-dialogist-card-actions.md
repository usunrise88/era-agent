# Agent Note: Dialogist cards prepare the next request instead of running it

Status: implemented

English | [中文](2026-12-01-dialogist-card-actions.zh.md)

## Problem

A [Dialogist result card](2026-12-01-dialogist-business-cards.md) showed an object and ended there. To act on it a person typed the whole next request, naming the object by hand, or opened the product.

## Decision

**A button writes, the person sends.** It puts a ready request into the input field of that Agent session, after whatever is already typed, and leaves the cursor at its end. No tool is called and nothing is sent. Objects with a mention type go in as the [`@type:name` chip](2026-11-30-dialogist-mentions.md), so their id reaches the model the usual way. There are no destructive actions and no confirmations of their own.

**Which cards offer what** is one table in `dialogistCardActions.ts`: a knowledge base (ask it, add a file, connect to Agents), a Forge agent (test, versions, what changed), a journal conversation (analyze), a Polygon run (report, repeat), and a reindex button on each row of a sources card.

**Two actions open the app's own windows.** "Add file" shows the system file window and then the chat upload dialog, fixed to that base; "Connect to Agent" is the knowledge page's dialog. Both need the base id and are left out without it.

**No input field, no actions.** The Agent composer registers itself by tab and topic while it can take a request; the page with the message list offers card actions only while one is registered. Multi-select, message editing, the tool flow pane and image export therefore show none.

**Ids come from the card's page, else from the call arguments**, so cards saved by earlier versions work. A sources card knows its base only by id; the name for the request is looked up in the mention list when the button is pressed, and the request does without it when that fails.

## Alternatives considered

- Calling the tool from the button would skip the person's reading of the request and the agent's approval, and would need confirmations of its own.
- Replacing the draft, as starter questions do after asking, loses or interrupts typed work for a one-line request.
- Broadcasting an event without a registry would draw buttons where no input field can take them.
- Storing ids in the card would not help messages saved earlier.

## Consequences

- A request is plain text in the interface language and can be edited before it is sent.
- Conversations and runs have no mention type: they are named by robot and start, or by run name, and the agent takes the id from the conversation.
- Pressing a button twice writes the request twice.
- Buttons disappear while an approval or a question from the agent replaces the input field.

## Verification

- Regression — `src/renderer/enterprise/dialogist/__tests__/useDialogistCardActions.test.tsx`: no actions without an input field, the text and mention of each request, saved cards without a page, the windows and when they are left out, no id in any request.
- Regression — `src/renderer/components/composer/__tests__/composerInputAdapter.test.ts`: a request goes after the typed draft and its chips, and its mention reaches the model with the id.
- Regression — `src/renderer/enterprise/atlas/__tests__/ChatKnowledgeUpload.test.tsx`: files picked from a card go to that base under the advertised limits.
