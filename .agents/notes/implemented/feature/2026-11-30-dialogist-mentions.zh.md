# Agent Note：以 `@type:name` 提及 Dialogist 对象

Status: implemented

[English](2026-11-30-dialogist-mentions.md) | 中文

## 问题

用户向 Agent 询问某个知识库、机器人、对话代理或工具时，只能手动输入名称。模型随后得先搜索它、猜测用哪个工具读取，而且无法区分同名对象；真实组织中常有多个同名对象。

## 决策

**类型按实体划分，而不是按产品。** `knowledge_base`、`robot`、`agent`（Forge 对话代理）和 `instrument`（Forge 工具）。`robot` 列出 Forge 机器人，语音引擎的会话工具接受同一批 id。

**同一个 `@` 菜单中分两步。** Agent 输入框把类型排在文件和历史会话之上；选中一个类型会写入 `@type:`，随后列出该类型的对象。已输入的查询只有在仍有名称匹配时才会跨过空格，因此普通文字和文件提及的行为不变。同名对象依次用创建时间和序号区分。

**标签是 `reference` 令牌。** 其标签文字和提示文本都是 `@type:name`；对象 id 只存在于令牌 id `dialogist:<type>:<id>` 中。消息的编辑器快照本来就会持久化这些内容，因此草稿、队列、编辑和分叉无需新的令牌类型或消息部分即可保留它。输入历史只保存字符串，因此把标签记录在每条记录旁边。

**id 只为模型添加。** 主进程构建用户轮次时（`buildAgentUserContent` 和 Claude Code 的内容构建器），为每个被提及的对象追加一行：类型、标签、id 以及读取它的 Dialogist 工具调用。存储的文本保留 `@type:name`，因此标题、搜索、复制和导出都不会显示 id。

**列表来自受管的 Dialogist 服务器。** `DialogistEntityService` 调用 `atlas_kb_list`、`forge_robots_list`、`forge_agents_list` 和 `forge_tools_list`：与 Agent 自身工具使用相同的连接、组织和权限，且从不触发交互式登录。结果按用户和组织缓存：30 秒内视为最新，之后在最长 10 分钟内先返回缓存、同时重新请求。菜单最多等待 8 秒。缺少登录、权限或连接时，显示一行不可选的说明。

**只有带该服务器的 Agent 才提供类型。** 其他 Agent 看到一行解释，因为它读不到被提及的对象。

## 考虑过的替代方案

- 直接调用产品 API：provisioning 没有提供 Forge 的列表 API，而且这会成为第二条授权路径，可能与 Agent 的工具不一致。
- 像知识库标签那样把 id 和指令写进消息文本：id 会出现在会话标题、搜索结果和复制的文本中。
- 新增消息部分或令牌类型：队列、编辑和提交的每条路径都要携带它，旧版本还会因为未知类型拒绝整个编辑器快照。
- 让所有 `@` 查询都允许空格：文件提及会让菜单在普通文字间一直打开。

## 影响

从缓存列表中选取的名称最多可能滞后 10 分钟。聊天输入框和没有该服务器的 Agent 不提供提及；手动输入或以纯文本粘贴的提及不携带 id。菜单一次显示 50 个对象，其余通过输入名称或代码的一部分找到。

## 验证

- 回归测试 — `src/shared/ai/dialogist/__tests__/mention.test.ts` 和 `src/main/ai/runtime/__tests__/agentUserContent.test.ts`：列表结果可被读取，不安全的 id 被拒绝，模型在可见文本之后拿到 id 和工具调用。
- 回归测试 — `src/main/enterprise/dialogist/__tests__/DialogistEntityService.test.ts`：状态、缓存、组织隔离和等待上限。
- 回归测试 — `src/renderer/enterprise/dialogist/__tests__/useDialogistMentions.test.tsx` 和 `mentionLifecycle.test.ts`：两步选择、整体标签、不显示 id 的同名区分、空格处理，以及在草稿、队列、编辑和历史中的保留。
- 回归测试 — `src/shared/ai/__tests__/agentSessionFollowups.test.ts` 和 `src/renderer/components/QuickPanel/__tests__/view.test.tsx`：编辑排队消息时保留提及；只有被允许的查询可以跨过空格。
