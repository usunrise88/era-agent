# Agent Note: 终止循环的智能体回合并为内置网页搜索限速

Status: implemented

[English](2026-12-09-agent-loop-and-search-pacing.md) | 中文

## Problem

一个 Qwen 4 智能体回合不断重复近乎相同的网页搜索，直到所有者手动停止：22 分钟内约 340 次模型请求，最后 190 次每两秒一次。Durable 运行时只在达到回合上限时结束回合，而行为闸门只在目标轮次内才能看到之前的调用，因此没有任何规则能说出“这个搜索已经执行过”。搜索工具也从不告诉模型某次查找失败了；内置搜索还会把每个查询立即发给 Bing、DuckDuckGo 和 Brave：DuckDuckGo 已开始返回验证页，Brave 只提供需要其页面脚本才能解码的链接，于是每次都由备用提供方给出那五条结果。

## Decision

行为闸门在每个回合中都读取 `turnCalls`，即本回合先前的调用及其结局，并拒绝重复本回合工作的调用。拒绝是一条简短的工具结果，告诉模型直接作答，因此循环的回合以回答结束而不是以错误结束：

- 与先前某次搜索的词语相似度不低于 80% 的网页搜索，忽略大小写、引号、顺序以及 `OR`/`AND`；
- 再次抓取同一页面（URL 去掉片段和结尾斜杠后相同）；
- 超过 `agent.web_search.max_per_turn`（15）的搜索；
- 连续失败五次的工具，以及三次给出相同结果的调用；
- 超过 `agent.max_steps_per_turn`（200，0 表示不限制）的任何调用。

失败的网页查找现在是 MCP 错误结果，每次工具调用都会记录其名称和参数的简短哈希，网页搜索卡片会把被拒绝或被放慢的搜索显示为一条简短提示，而不是红色的“错误”标签。

内置搜索一次只执行一个搜索。任意一分钟内的第六次搜索等待一秒，第七次两秒，依此类推，上限为 `chat.web_search.throttle.max_delay_seconds`（8，0 表示不暂停），带 20% 的随机抖动；`chat.web_search.throttle.free_per_minute`（5）设定免等待的搜索数。返回验证页或 HTTP 429/403 的引擎先休息一分钟，之后每多一次拦截休息时间加倍，最长 30 分钟，搜索继续交给下一个引擎。所有引擎都拒绝时，模型会被告知搜索暂时放慢且不应重复，用户会看到一条简短提示。Brave 不再是默认引擎。

## Alternatives considered

- 依靠模型的推理模式来避免循环被否决：循环是真实的搜索刷屏，无论何种模式，防护都必须有效。
- 仅设搜索上限无法阻止其他工具中的循环；步数上限和重复失败规则是通用的。
- 在主进程中限速会丢失只存在于 utility 进程中的引擎信息；因此队列和休息由 utility 进程负责，主进程只传递两项设置。
- 解码 Brave 的链接因[引擎请求笔记](2026-11-30-open-websearch-engine-requests.md)中记录的原因被否决。

## Consequences

一个回合需要超过 15 次搜索的模型会被告知作答；用户可以调高该设置。引擎的休息状态保存在 utility 进程中，该进程闲置两分钟后停止，因此搜索中断一段时间后，较长的休息会提前结束。其他站点的页面抓取不限速。限速会在有人极频繁搜索时拖慢搜索，这正是目的，但连续十五次搜索大约需要一分钟。

## Verification

- Regression — `packages/agent-behavior/tests/core/approval/loopGuard.test.ts`：相似查询、重复抓取、搜索和步数上限、重复失败与重复结果会被拒绝；不同的搜索和嵌套调用放行。
- Regression — `packages/agent-behavior/tests/orchestration/gate.test.ts`：重复搜索变为拒绝并且回合以回答结束；不同的搜索可执行到配置的上限。
- Regression — `packages/agent-runtime-pi-durable/tests/behaviorContract.test.ts`：真实的 Durable 工具链向闸门提供本回合的调用及其结局。
- Regression — `src/main/services/webSearch/openWebSearch/__tests__/searchPacing.test.ts`：在假时钟和假引擎上，暂停随突发增长并不超过上限，搜索排队，被拦截的引擎以加倍的时间休息并被绕过，普通失败和空结果不会导致休息。
- Regression — `src/renderer/components/chat/messages/tools/webSearch/__tests__/MessageWebSearch.test.tsx`：被拒绝或被放慢的搜索显示其简短提示，其他错误仍显示失败标签。
- Regression — `src/main/services/webSearch/providers/__tests__/OpenWebSearchProvider.test.ts` 与 `src/main/services/webSearch/__tests__/WebSearchService.test.ts`：搜索等待较久时用户会被提示一次，所有引擎都拒绝的搜索会以“搜索放慢”传达给模型，除非备用提供方找到了结果。
