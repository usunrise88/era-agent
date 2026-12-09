# Agent Note: Stop a looping agent turn and pace built-in web search

Status: implemented

English | [中文](2026-12-09-agent-loop-and-search-pacing.zh.md)

## Problem

A Qwen 4 agent turn re-ran near-identical web searches until the owner stopped it: about 340 model requests in 22 minutes, the last 190 one every two seconds. The Durable runtime only ended a turn at its turn limit, and the behavior gate saw earlier calls only inside a goal round, so no rule could say "this search already ran". The search tool also never told the model that a failed lookup had failed, and the built-in search sent each query to Bing, DuckDuckGo and Brave straight away: DuckDuckGo had begun to answer with a challenge page, and Brave only ever serves links its page scripts decode, so the fallback provider supplied the five results every time.

## Decision

The behavior gate reads `turnCalls`, the turn's earlier calls and how each ended, in every turn, and refuses a call that repeats the turn's work. The refusal is a short tool result that tells the model to answer, so a looping turn ends with an answer rather than an error:

- a web search whose words are at least 80% the same as an earlier search's, ignoring case, quotes, order and `OR`/`AND`;
- a page fetched again (the URL without its fragment or trailing slash);
- searches past `agent.web_search.max_per_turn` (15);
- a tool that failed five calls in a row, and a call that gave the same result three times;
- any call past `agent.max_steps_per_turn` (200, 0 for no limit).

A failed web lookup is now an MCP error result, every tool call logs its name and a short hash of its arguments, and the web search card shows a refused or slowed search as a short note in place of the red "error" label.

Built-in search runs one search at a time. The sixth search in any minute waits one second, the seventh two, and so on up to `chat.web_search.throttle.max_delay_seconds` (8, 0 for no pause), with 20% jitter; `chat.web_search.throttle.free_per_minute` (5) sets the free searches. An engine that answers with a challenge page or HTTP 429/403 rests for a minute, then twice as long for each further block, up to 30 minutes, and the search goes on with the next engine. When every engine refuses, the model is told that search is temporarily slowed and must not be repeated, and the user sees a short note. Brave is no longer a default engine.

## Alternatives considered

- Relying on the model's reasoning mode to prevent the loop was rejected: the loop was real search spam, and the guard must hold whatever the mode.
- A search limit alone would not have stopped a loop in any other tool; the step limit and the repeated-failure rule are general.
- Throttling in the main process would lose the engine knowledge that lives in the utility process; the utility process owns the queue and the rest, and main only passes the two settings.
- Decoding Brave's links was rejected for the reason recorded in [the engine requests note](2026-11-30-open-websearch-engine-requests.md).

## Consequences

A model that needs more than 15 searches in a turn is told to answer; the user can raise the preference. Engine rests are kept in the utility process, which stops after two idle minutes, so a long rest ends early after a pause in searching. Page fetches of other sites are not paced. The pace limit holds searches back when someone searches very often, which is the point, but a burst of fifteen searches takes about a minute.

## Verification

- Regression — `packages/agent-behavior/tests/core/approval/loopGuard.test.ts`: similar queries, repeated fetches, the search and step limits, repeated failures and repeated results are refused; different searches and nested calls pass.
- Regression — `packages/agent-behavior/tests/orchestration/gate.test.ts`: a repeated search becomes a refusal and the turn ends with an answer; different searches run up to the configured limit.
- Regression — `packages/agent-runtime-pi-durable/tests/behaviorContract.test.ts`: the real Durable harness gives the gate the turn's calls with how each ended.
- Regression — `src/main/services/webSearch/openWebSearch/__tests__/searchPacing.test.ts`: on a fake clock and engine, pauses grow with a burst and stay under the ceiling, searches queue, a blocked engine rests with doubling and is bypassed, and ordinary failures and empty answers cause no rest.
- Regression — `src/renderer/components/chat/messages/tools/webSearch/__tests__/MessageWebSearch.test.tsx`: a refused or slowed search shows its short note, and any other error keeps the failure label.
- Regression — `src/main/services/webSearch/providers/__tests__/OpenWebSearchProvider.test.ts` and `src/main/services/webSearch/__tests__/WebSearchService.test.ts`: the user is told once a search waited long, and a search every engine refused reaches the model as a slowed search unless the fallback provider found results.
