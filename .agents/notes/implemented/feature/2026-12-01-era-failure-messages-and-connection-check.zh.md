# Agent Note：Era 用直白的话说明故障并检查连接

Status: implemented

[English](2026-12-01-era-failure-messages-and-connection-check.md) | 中文

## 问题

故障显示的是服务器自己的英文原话，或是猜错的标题：Dialogist 的 401 要求填写 API 密钥，任何无法识别的流式错误都归咎于网络，Atlas 读取失败看起来像一个空知识库。MCP 客户端在五次尝试后停止连接，直到服务器被重启，且不作任何提示。登录移交被拒绝后，产品停在自己的登录页上，没有说明原因。支持人员无从了解各连接的状况。

## 决策

**故障只解读一次。** `src/shared/utils/failure.ts` 把任一进程的错误归为一个 `FailureKind`；标题与提示使用 `failure.<kind>.*` 键，操作集中在渲染进程的一张表中。它建立在 `classifyErrorCategory` 之上，并补充 Dialogist 登录、Atlas 代码与语句、证书、离线和磁盘已满。当状态码、名称或原因在 IPC 中丢失时，由主进程附上类别。

**不编造原因。** 无法识别的错误保持 `unknown`，使用中性标题，原文放在“详情”中。Atlas 索引失败发生在服务器端，因此只指明 Atlas 自己给出的原因。其他服务商的密钥被拒时，保留上游的措辞和设置页。

**工具调用错误仍是一行。** 不恢复任何 Dialogist 错误卡片。

**MCP 客户端会说明已放弃，并能恢复。** 状态带有 `retryStopped`；尝试用尽时通知主窗口一次。每 30 秒用 `HEAD` 探测一个因暂时原因失败的远程服务器：网络恢复，或服务器在无法访问后重新可达，即获得一次尝试。登录被拒或客户端错误则等待用户处理。

**检查只读取。** `diagnostics.connection.check` 覆盖 Dialogist ID、模型网关（列出模型）、Atlas、MCP 服务器、登录移交、代理和版本。它不应用任何配置下发、不重启任何东西、不产生费用；唯一的付费请求是 `diagnostics.connection.trial_model`，有单独的按钮。包含设置的报告会附上检查结果，并与其他内容一样脱敏。

**只在措辞不同处区分 Era。** 聊天错误卡片和会话提示按 `features.dialogistAuth` 分支；Cherry 构建保留原有卡片。

## 考虑过的替代方案

- 扩展上游的 `ErrorCategory` 集合会在每次合并时冲突，并改变 Cherry 构建。
- 按组件分别改写会产生多份逐渐走样的副本。
- 用定时器无限重试会不断冲击返回错误的服务器，还可能擅自弹出 OAuth 窗口。
- 定时运行检查会带来无人要求的流量。
- 恢复 Dialogist 错误卡片已被所有者否决。

## 影响

- 新的故障在表中收录之前显示为 `unknown`。
- 没有代码的 Atlas 语句按措辞匹配；服务器改写措辞后会退回显示原文。
- 保存报告现在会发出检查的只读请求。
- `DialogistAuthState` 增加 `sessionExpiredError`；`McpRuntimeStatus` 增加 `retryStopped`。

## 验证

- 回归测试 `src/shared/utils/__tests__/failure.test.ts`：各类别的真实错误形态，以及保持未知的情况。
- 回归测试 `src/main/ai/mcp/__tests__/McpRuntimeService.recovery.test.ts`：提示、故障后的重连、不重试被拒的登录。
- 回归测试 `src/main/services/diagnostics/__tests__/connectionCheck.test.ts`：检查读取的内容，以及不应用、不计费。
- 回归测试 `ErrorBlock.era.test.tsx` 与 `ConnectionCheckDialog.test.tsx`：操作、详情、报告、试用请求仅由按钮触发。
- 实机：Linux xvfb，在隔离的网络命名空间中使用伪造服务器：任务中的每一种故障，浅色与深色主题。
