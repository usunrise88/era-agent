# Agent Note: 为完成配置的组织提供 Dialogist 智能体和通用智能体

Status: implemented

[English](2026-11-30-dialogist-provisioned-agents.md) | 中文

## 问题

Dialogist 配置成功后，用户只有内置智能体。0.3.6 的验收清单要求提供一个连接受管 Dialogist MCP 服务器的 Dialogist 智能体，以及一个不带该服务器的通用智能体。以「Era Agent」列出的内置助手本来就自称通用型智能体，再单独建一个通用智能体会与它重复。已登录时每次应用启动和切换组织都会执行配置流程，因此负责创建 Dialogist 智能体的代码在一次安装的生命周期内会运行很多次，其中包括用户编辑或删除它之后。

首次尝试在测试中回滚了整个配置事务。主进程的 `t()` 在未显式指定语言时会求值 `app.getLocale()`，而配置流程的测试用一个只有 `net` 的对象替换了 `electron`，于是在事务内为智能体名称做本地化时抛出异常，连同提供商与模型记录一起回滚。Electron 本身有这个方法，缺口在测试替身上，现在它已提供该方法。

## 决策

**Dialogist 智能体。** `provisionDialogistAgentTx` 在配置流程的写事务内运行，且只在响应中 `ai_gateway.default_model` 对应的记录已确保存在之后执行。没有可用网关或默认模型的响应不创建任何内容。异常不做捕获：智能体与其指向的模型一起提交或一起回滚。它是用户拥有的普通 Pi Durable 智能体，没有 `builtin_role`，指令为空，名称取自创建时刻的应用语言，并和预置的内置智能体一样带一个会话。

`app_state` 标记 `dialogist:provisionedAgent` 与智能体一同写入。标记存在即表示不再改动或创建该智能体，无论记录后来发生了什么。该智能体还要求受管服务器存在（名称 `@cherry/dialogist`，安装来源 `builtin`）。该记录缺失时不创建也不写标记，因此它会在之后的某次配置中出现。已经登录过的安装没有标记，会在下一次配置时获得它。

**通用智能体。** Era 版本把内置助手按应用语言命名为「通用智能体」（`agent.builtin.cherry_assistant.general_name`）。由于填充数据早于偏好设置，全新资料库按品牌的启动语言填入该名称；运行时重建的内置助手取当前应用语言。`EraGeneralAgentNameUpgradeSeeder` 按已存储的应用语言把已安装的副本改名一次，且仅当名称仍是某个 Era 版本给它的名称时：`Era Agent`、`Era Assistant`、`Era Ассистент`、`Cherry Assistant` 或 `Cherry 小助手`。只改名称：id、指令、技能、模型和历史都保留。Era Support、应用自身名称和 Cherry 版本不受影响。

## 考虑过的替代方案

- 在内置助手旁另建一个通用智能体，会让用户面对两个难以区分的通用智能体，而已经在用户机器上创建的智能体无法收回。负责人选择了改名。
- 在配置流程中改名，会让尚未登录的安装以及之后重建的内置助手仍使用旧名称。
- 为 Dialogist 智能体保留一个 `builtin_role` 会让它成为带打包提示词和恢复路径的系统身份。需求是一个归用户所有的智能体。
- 按名称识别已有的 Dialogist 智能体，在改名后会产生重复。
- 以智能体记录（含回收站中的记录）为凭据，回收站清除后就忘记了删除操作。
- 由数据库 seeder 创建 Dialogist 智能体时，组织模型尚不存在。
- 先创建不带服务器的智能体、之后再绑定，无法区分「尚未绑定」和「用户已移除」。

## 影响

删除、改名或编辑 Dialogist 智能体是永久有效的。标记属于本次安装，切换组织或账号不会创建新的智能体；用户移除过受管服务器的安装，需重新安装服务器后才会得到该智能体。两个名称都不随之后的语言切换而改变。曾特意手动输入某个旧默认名称的用户，会被改名这一次；回收站中的内置助手原地改名并继续留在回收站。

对话里的称呼与列表中的名称一致。Era 版本在打包的提示词和「启用此技能」对话框中，用当前应用语言的通用智能体名称填入 `{{brandAssistantName}}` 所在位置，因此助手自我介绍时、以及 Era Support 提到它时都使用该名称。这是产品给该角色的名称，不跟随用户自行修改的名称。其他位置的该宏仍是「Era Assistant」或「Era Ассистент」，目前只用于 Era 已隐藏的默认聊天助手。渲染进程为对话框单独保存一份 `agent.builtin.cherry_assistant.general_name`，由测试保证它与主进程一致。

## 验证

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`：在内置智能体之外新增一个使用配置下发模型并带受管服务器的智能体；再次执行既不重复创建也不撤销用户修改；进回收站或已清除的智能体不会复活；缺少服务器或模型时配置仍以 ready 结束，智能体之后会出现。
- Regression — `src/main/data/db/seeding/seeders/__tests__/EraGeneralAgentNameUpgradeSeeder.test.ts`：每个旧默认名称都会改名，其余字段和历史保留；已改名的、Support 以及用户智能体保持不动；改名只发生一次，既不恢复也不重建，适用于全新和重建的内置助手，并跳过 Cherry 版本。
- Regression — `src/main/ai/agents/builtin/__tests__/BuiltinAgentProvisioner.test.ts`、`src/main/ai/agents/prompt/buildAgentPrompt.test.ts` 与 `src/renderer/hooks/__tests__/useSkillLauncher.i18n.test.tsx`：打包的提示词、兜底提示词和对话框使用列表中的名称。
