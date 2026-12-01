# Agent Note：Era 内置俄罗斯 AI 服务商

Status: implemented

[English](2026-12-01-era-russian-ai-providers.md) | 中文

## 问题

Era 面向俄罗斯市场，但用户只能通过自建服务商来连接俄罗斯的模型服务：手工拼接地址、猜测服务端拒绝哪些参数、并在智能体运行失败后才知道某个模型不能调用工具。Yandex AI Studio 要求在模型 ID 和请求头中带上云目录；MWS GPT 要求在地址中带上项目名。

## 决策

**在服务商注册表中加入五个预设。** `yandex`、`mws`、`cloudru`、`neuraldeep` 和 `justai`，密钥由用户填写，不由 Dialogist 管理。仅 Era 运行的播种器会把它们一次性排到 Dialogist 之后。它们没有品牌图标，头像为首字母。按所有者的要求，不添加 GigaChat。

**目录或项目是独立的字段。** `providerSettings.projectId`，在设置页和配置向导中填写。MWS 预设地址保留 `{project}`，发请求时替换；Yandex 的模型 ID 保持 `<model>/<version>`，在请求体中变为 `gpt://<目录>/…`，因此更换目录不会使已保存的模型失效。缺少该字段时请求在发出前就失败，故障卡片会指明缺少哪个字段。

**只发送服务端文档写明的内容。** MWS 和 Cloud.ru 使用 `max_completion_tokens`；MWS 不发送 `stop`；Yandex 不发送 `stream_options`，工具选择只有 `auto`/`none`。仅当用户选择了推理强度时才发送该参数，对 Cloud.ru 和 Just AI 完全不发送。Caila 适配器地址不追加 `/v1`。

**让 Yandex 的工具调用 ID 唯一。** YandexGPT 以函数名作为调用 ID；同一工具第二次调用时智能体回合会失败，应用还会把模型请求重复数百次。`src/main/ai/provider/yandex.ts` 在响应中给这类 ID 加标记，在请求中还原。

**模型列表来自各服务端。** 只保留对话模型。上下文窗口优先取自列表，Yandex 和 MWS 则取自文档。工具能力来自目录或服务端文档；没有该能力的模型标记为“工具支持未确认”，而不是隐藏。

**这些元数据放在应用代码中，而不是 `provider-models.json`。** 下载的目录快照会替换该文件。

## 考虑过的替代方案

- 注册表中的模型覆盖项：打包版本中的远程目录更新会把它们抹掉。
- 把完整的 `gpt://` URI 存为模型 ID：更换目录后过期，而且 ID 中的 `//` 会进入 DataApi 路径。
- 在代码里根据裸主机名拼出 MWS 地址：用户看不到项目填到了哪里。
- 隐藏未确认支持工具的模型：列表给出的信息不足以断定它们不支持。
- 在网关中为所有服务商生成唯一的工具调用 ID：影响全部服务商，需要单独决策。

## 影响

- 写入代码的文档事实（参数名、上下文窗口、支持工具的 Yandex 模型）会随服务端文档过时；用户可以在模型设置中修正能力和窗口。
- Yandex 流式响应不返回 token 用量，因此上下文占用只是估算。
- 只列出对话模型；这些服务端的向量、重排序、语音和图像模型未接入。
- 代码工具（Era 中隐藏）读取地址时不会替换 `{project}`。
- 没有对任何真实服务做过验证。

## 验证

- Regression — `src/main/ai/provider/__tests__/russianProviders.integration.test.ts`：在回环服务器上验证地址、请求头、参数、列表信息、重复的 Yandex ID 以及缺少目录的情况。
- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`：下发配置不会改动这些服务商、它们的模型以及使用它们的智能体。
- Regression — `reportSecrets.test.ts`：五个服务商的密钥以及 Yandex 和 MWS 密钥格式不会进入报告压缩包。
- Regression — `failure.test.ts`、`toast.test.ts`、`ProviderApiSetupDialog.test.tsx`、`russianProviderOrderSeeder.test.ts`。
- 实机：Linux、xvfb，在隔离的网络命名空间中用一个假服务模拟五种地址：配置、密钥检查、每个服务商的一次智能体工具调用、故障提示，以及针对假 Dialogist ID 的配置下发。
