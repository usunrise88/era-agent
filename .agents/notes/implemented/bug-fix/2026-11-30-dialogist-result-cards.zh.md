# Agent Note: 从完整应答生成 Dialogist 结果卡片，并显示在工具历史之外

Status: implemented

[English](2026-11-30-dialogist-result-cards.md) | 中文

## 问题

智能体完全看不到 Dialogist 结果卡片。智能体运行在 Durable 运行时上，其投影把 MCP 结果变成不带 `content` 的解析后 JSON 或纯文本，而卡片却在 `content` 里查找文本块。此前的测试只覆盖了解析器，所以没有任何用例失败。

仅改为读取投影后的输出也不够。模型收到的文本在 16 KB 处截断，之后大型 JSON 无法再解析。当结构化值与服务器文本不一致时，应用桥接层会把它作为第二段文本追加，因此列表应答到达时是两份 JSON 文档。超过传输上限的部件会被延迟加载，`codemode` 脚本会丢弃超过 64 KB 的嵌套结果。此外，卡片画在工具块内部，回合结束后工具块会折叠；卡片按工具名前缀而非服务器选择；来源不是链接；状态色调按子串匹配，于是 `inactive` 和 `incomplete` 被显示为成功。

## 决策

Durable MCP 桥接层在 Main 进程里根据完整的结构化结果构建卡片视图模型，且仅针对受管服务器（`installSource: builtin`，名称 `@cherry/dialogist`）的成功调用。该模型带版本号（`v: 1`），上限 16 KB，只含名称不含 id，并且绝不抛错。哪些调用有卡片、卡片打开到哪里，由[Dialogist 业务卡片](../feature/2026-12-01-dialogist-business-cards.md)决定；构建器不认识的结构没有卡片。

卡片随工具结果的 `details.dialogistCard` 传递，最终落在 `resultProviderMetadata.cherry.dialogistCard`。工具的 `output` 保持不变，因此模型读到的字节与原来一致，历史重放不受影响。传输投影在归档超大部件的其余内容时保留卡片。受管服务器上没有卡片的调用不带 `details`：结构化结果的第二份副本会让较大的 `codemode` 结果超出保留上限。

渲染进程把卡片画在工作步骤与回答文本之间，无需展开任何内容即可看到；参数与原始应答仍留在每次调用的工具块里。判定依据是已配置的服务器，绝不是工具名。没有已存卡片的部件（其他运行时、旧消息）会根据它仍带有的响应构建卡片；被截断的应答不绘制卡片。

状态词逐个映射到色调；未知的词以中性方式显示。

Prism 查询只返回列 id，日志对话也只用 id 指代机器人。供人阅读的名称来自 Prism 目录：优先取模型自己的 `prism_catalog` 调用结果，否则桥接层在绘制 `prism_query` 或 `prism_conversation_get` 结果时调用一次 `prism_catalog`，限时五秒。失败时记录日志，列名沿用从 id 读出的名称，机器人则不显示。

## 考虑过的替代方案

- 在渲染进程解析面向模型的输出，会因 16 KB 截断、延迟加载或 `codemode` 上限而丢失所有大型应答。
- 把完整结构化结果存到部件上，会让无上限的载荷进入持久化消息并跨越进程边界。
- 把卡片放进 `output`，会在之后每个回合重放给模型。
- 提高模型文本上限，等于为了一个显示问题在每次调用上消耗上下文。
- 按工具名选择，会让其他服务器的 `atlas_search` 也得到卡片。
- 自动展开工具块会让历史里塞满参数和 JSON，且卡片仍然藏在折叠的回合内。
- 在应用里维护 Prism 指标 id 的翻译表，会与产品自身的名称产生偏差。

## 影响

持久化消息新增 `resultProviderMetadata.cherry.dialogistCard`。应用读不懂版本的已存卡片会被忽略，改用响应本身。卡片是调用当时的快照：改进某个视图不会重画已存卡片。

绘制统计数据或日志对话可能多出一次模型并未发起的只读 `prism_catalog` 调用。Claude Code 运行时与助手聊天不存储卡片，因此只根据响应绘制，没有目录名称。

视图依赖各产品的字段名。字段改名后它只会从卡片中消失而不会报错，无法识别的应答没有卡片。只有当配置响应为某产品给出 URL 时才显示产品链接。

## 验证

- Regression — `src/main/ai/runtime/piDurable/PiDurableRuntimeConnection.test.ts`：直接调用、`codemode` 调用与被截断的应答经过真实运行时后仍有卡片；其他服务器的同名工具没有卡片；模型内容不含卡片。
- Regression — `src/main/utils/__tests__/messageOutputProjection.test.ts`：归档后的部件保留卡片。
- Regression — `src/shared/ai/dialogist/__tests__/buildCard.test.ts`：每种结构画出对应视图且不含 id，不超过大小上限，任何载荷都不抛错。
- Regression — `src/renderer/components/chat/messages/tools/mcp/dialogist/__tests__/DialogistCards.test.tsx`：服务器判定、状态、折叠、链接以及缺少卡片时的回退。
- Regression — `src/renderer/components/chat/messages/blocks/__tests__/MessagePartsRenderer.test.tsx`：工具历史保持折叠时卡片可见。
- Regression — `src/renderer/components/chat/messages/tools/mcp/dialogist/__tests__/dialogistContrast.test.ts`：两套 Era 主题下卡片文字与状态标记均达到 4.5:1。
