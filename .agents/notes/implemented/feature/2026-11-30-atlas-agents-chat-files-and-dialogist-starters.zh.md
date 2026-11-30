# Agent Note: 从两端连接知识库，并为 Dialogist 对话提供开场问题

Status: implemented

[English](2026-11-30-atlas-agents-chat-files-and-dialogist-starters.md) | 中文

## Problem

知识库只能在智能体设置里绑定到智能体，因此查看某个知识库的人既看不出、也改不了谁在检索它。对话里的文件只能随消息发送；要放进知识库，得在知识库页面重新选择一次，而支持的格式和大小只有在失败后才知道。已预置的 Dialogist 智能体的空白对话也没有任何提示说明可以问它什么。

## Decision

**从知识库一侧连接。** 知识库页面的“连接到智能体”列出各个智能体并带复选框，勾选变化时即通过常规的智能体更新写入 `knowledgeBaseIds`。通用智能体显示为已勾选且锁定，因为它无需绑定即可检索所有知识库；受限的支持与诊断智能体不列出。

**更新时只检查新增的知识库。** 智能体更新时的 Atlas 可见性检查现在跳过已绑定的知识库。此前，只要有一个已绑定的知识库被删除或属于其他组织，之后对绑定的任何修改都会被拒绝，包括移除另一个知识库。

**对话文件保持附加，同时可以放入知识库。** 当智能体输入框中有带路径的文件且 Atlas 可用时，会出现一条“添加到知识库”的提示。对话框按 `/me` 返回的内容写明支持的格式与大小上限，并排除不符合的文件。每个文件单独通过 `AtlasKnowledgeService.uploadFileSources` 发送。

**进度从知识库的来源列表读取。** 已接收的来源 id 与状态按会话保存在渲染进程内存缓存中，因此不随输入框卸载而丢失。每个知识库只轮询一次其最新来源；一个文件在其所有来源结束前都算索引中，这也覆盖了会展开成多个来源的压缩包。被拒绝和索引错误都显示服务器原文。

**开场问题取决于连接拥有的工具。** Main 只对预置时创建的那个智能体、且它仍绑定受管服务器、并处于登录状态时，回答 `dialogist.starters.list`。每个问题标明能回答它的只读工具；MCP 服务器只列出该连接有权限的工具。按产品轮流选取，最多六个。点击只填入输入框，不发送。受管服务器变为已连接时，渲染进程会再问一次，因为登录后的第一次回答可能早于连接完成。

## Alternatives considered

- 为“把一个知识库绑定到多个智能体”单独做接口，会重复智能体更新及其检查。
- 每次拖入文件都询问“附加还是入库”会拖慢常见情况；而以入库代替附加会悄悄把文件从消息中拿走。
- 所有文件一次请求上传：zip 会返回多个条目，无法把结果对应回文件，并且一个文件被拒会让其他文件一起失败。
- `GET /jobs/{id}` 需要新增客户端调用；来源列表已经带有每个来源的状态和错误。
- 按预置中的产品列表选问题，描述的是组织拥有什么，而不是该连接能读什么。
- 给所有绑定了 Dialogist 服务器的智能体都提供问题，会让为其他工作创建的智能体也出现它们；按名称识别则在改名后失效。

## Consequences

添加到知识库的文件仍会随消息发送，除非移除它的标签。进度随窗口关闭而丢失，且只在该会话的输入框显示时轮询；知识库页面仍是正式记录。超出知识库最新 500 条的来源会显示为未完成。删除了预置智能体并自建的用户看不到开场问题。服务器不可达时打开空白的 Dialogist 对话会计入 MCP 客户端的连接尝试次数，与 `@` 菜单相同。

## Verification

- Regression — `src/renderer/enterprise/atlas/__tests__/AtlasAgentsDialog.test.tsx`：已绑定的智能体处于勾选状态，修改保留其他绑定，系统智能体锁定或隐藏。
- Regression — `src/main/data/api/handlers/__tests__/agents.test.ts`：只检查新增的知识库。
- Regression — `src/renderer/enterprise/atlas/__tests__/ChatKnowledgeUpload.test.tsx`：展示限制，被排除的文件不发送，索引可到达完成，拒绝与索引错误可见，压缩包按一个文件结束。
- Regression — `src/shared/ai/dialogist/__tests__/starters.test.ts` 与 `src/main/enterprise/dialogist/__tests__/dialogistStarters.test.ts`：问题随列出的工具而定；其他智能体、未登录和被禁用的工具不提供。
- Regression — `src/renderer/enterprise/dialogist/__tests__/DialogistStarters.test.tsx`：点击问题会填入该对话的输入框。
