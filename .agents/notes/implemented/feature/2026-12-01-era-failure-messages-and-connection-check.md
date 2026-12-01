# Agent Note: Era words failures plainly and checks its connections

Status: implemented

English | [中文](2026-12-01-era-failure-messages-and-connection-check.zh.md)

## Problem

A failure showed the server's own English words, or a heading that guessed wrong: a Dialogist 401 asked for an API key, any unrecognised stream error blamed the network, and an Atlas read that failed looked like an empty base. The MCP client stopped connecting after five attempts until the server was restarted, and said nothing. A refused sign-in hand-over left a product on its own login page without a reason. Support had no way to learn how the connections stood.

## Decision

**One reading of a failure.** `src/shared/utils/failure.ts` turns an error from either process into one `FailureKind`; titles and hints are `failure.<kind>.*` keys, actions one table in the renderer. It builds on `classifyErrorCategory` and adds the Dialogist sign-in, Atlas codes and sentences, certificates, being offline and a full disk. Main attaches the kind where status, names or causes are lost over IPC.

**No cause is made up.** What is not recognised stays `unknown`, headed neutrally, with the original text under Details. Atlas indexing failures happen on the server, so only Atlas's own reasons are named for them. Another provider's refused key keeps the upstream wording and its settings page.

**Tool call errors stay a line.** No Dialogist error card returns.

**The MCP client says it gave up and comes back.** The status carries `retryStopped`; the main window is told once when attempts run out. Every 30 seconds a remote server that failed for a passing reason is probed with `HEAD`: a return of the network, or of the server after it could not be reached, earns one attempt. A refused sign-in or a client error waits for the person.

**A check only reads.** `diagnostics.connection.check` covers Dialogist ID, the model gateway (model listing), Atlas, MCP servers, the hand-over, the proxy and the version. It applies no provisioning, restarts nothing and bills nothing; the one paid request is `diagnostics.connection.trial_model`, on its own button. A report with settings includes the check's result, redacted like the rest.

**Era only where wording differs.** The chat card and the conversation toast branch on `features.dialogistAuth`; the Cherry build keeps its card.

## Alternatives considered

- Extending the upstream `ErrorCategory` set would conflict on every merge and change the Cherry build.
- Rewording per component keeps several copies that drift.
- Retrying forever on a timer would hammer a server that answers with errors and could open OAuth windows unasked.
- Running the check on a schedule would add traffic nobody asked for.
- Reviving Dialogist error cards was ruled out by the owner.

## Consequences

- A new failure shows as `unknown` until the table learns it.
- Atlas sentences without a code are matched by their wording; a reworded server message falls back to the original text.
- Saving a report now makes the check's read-only requests.
- `DialogistAuthState` gains `sessionExpiredError`; `McpRuntimeStatus` gains `retryStopped`.

## Verification

- Regression — `src/shared/utils/__tests__/failure.test.ts`: real error shapes of each kind and what stays unknown.
- Regression — `src/main/ai/mcp/__tests__/McpRuntimeService.recovery.test.ts`: the notice, reconnection after an outage, no retry of a refused sign-in.
- Regression — `src/main/services/diagnostics/__tests__/connectionCheck.test.ts`: what the check reads, and that nothing is applied or billed.
- Regression — `ErrorBlock.era.test.tsx` and `ConnectionCheckDialog.test.tsx`: actions, Details, report, the trial only on its button.
- Live, Linux under xvfb with fake servers in an isolated network namespace: every failure kind of the task, light and dark.
