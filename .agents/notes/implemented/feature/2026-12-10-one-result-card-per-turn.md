# Agent Note: A result card is drawn once per turn

Status: implemented

English | [中文](2026-12-10-one-result-card-per-turn.zh.md)

## Problem

An agent often reads the same thing twice while answering one message: it repeats a call, asks with other arguments, or does it again inside a `codemode` script. Each call drew its own card, so the answer carried identical cards one after another.

## Decision

**Within a turn the first of equal cards stays, and later ones are not drawn.** A turn runs from a user message to the next one, whatever number of assistant messages and calls it holds. Replies that share a parent are alternative answers to one message, so each counts on its own. The suppressed call keeps its line in the tool history, and nothing about it changes for the model or in storage.

**Equal means equal on screen.** Dialogist cards compare the card data with every value worded as drawn, plus the offered buttons; raw answers and arguments are not compared. Navigation, resource identity, scheduled task, session, diagnostic report and reported files cards compare what they show or open.

**The choice is derived from the messages.** `RepeatedCardsProvider` reads every row of the list, not only the mounted ones, and cards only ask it. Streaming, a reload and list virtualization therefore agree.

## Alternatives considered

- Registering cards as they render would make the result depend on which rows the virtual list has mounted.
- Comparing raw answers would keep cards apart over service fields nobody sees.
- Storing a flag in the message in Main would change saved data for a display rule and would not reach older conversations.

## Consequences

- A message sent while the agent is still working starts the count anew.
- When calls run in parallel and the later one finishes first, it shows its card until the earlier one finishes, then becomes a line.
- A reported files call has no history line of its own, so a repeated files card simply is not drawn.
- MCP App cards are server pages whose content the message data does not describe, so they are not compared.
- A new result card is compared only after `repeatedCards.ts` learns to read it.
- Deferred answers of calls that can draw a card are loaded for the whole list, including rows that are not mounted.

## Verification

- Regression — `src/renderer/components/chat/messages/tools/__tests__/repeatedCards.test.tsx`: equal and different cards, several replies of a turn, the next turn, alternative answers, `codemode` calls, unmounted rows, streaming, deferred answers and the other card kinds.
- Regression — `src/main/ai/runtime/piDurable/PiDurableRuntimeConnection.test.ts`: direct and `codemode` repeats through the real runtime, live and read back from history.
