# Agent Note: 由 Era 声明网关模型的能力

Status: implemented

[English](2026-12-08-era-qwen4-model-preset.md) | 中文

## Problem

注册表里没有 `dialogist` 提供商，配置下发只给出模型 id 和两个上限，因此 `qwen4-35b-a3b` 的记录没有任何能力。应用不显示视觉能力、没有推理控件、丢弃显式的“关闭”，智能体收到的附图也只是一个文件路径。

## Decision

**由 Era 自己的预设描述该模型**（`src/shared/data/presets/dialogist.ts`），事实来自[模型卡](https://huggingface.co/Qwen/Qwen4-35B-A3B)。记录通过空列继承预设，因此下发的上限和用户的设置仍然优先。已有记录在下一次配置下发时采用预设，只丢弃自身的空列。

**推理参数走 `chat_template_kwargs`。** “关闭”和每个档位都同时写入 `enable_thinking` 与 `reasoning_effort`，因为对话模板不接受两者矛盾。用户未选择时不发送任何参数，沿用服务器默认值。

**视觉模型除路径外还会直接收到智能体附件图片。** 图片会缩放；对 Dialogist 每张控制在 768 KiB 以内，因为每一轮都会重发历史，而代理限制请求体大小。

## Alternatives considered

- 让 Dialogist ID 下发能力，需要先改服务器并发布，应用才能工作。
- 把能力写进记录会让它固化，也无法与用户自己的选择区分。
- 发送默认档位会改变没有做过选择的用户的行为。
- 只靠 `read` 工具看图，取决于模型是否决定调用它。

## Consequences

- 网关以其他 id 提供的模型，在 Era 添加预设之前没有预设。
- 未声明视频输入。发给子智能体线程的消息不带图片。
- 服务器需要启用 `qwen4` 的工具与推理解析器；缺少后者时，推理内容会混在回答里。
- 大约十三张大图就会占满网关默认的 10 MiB 请求上限。
- 尚未对接真实模型验证。

## Verification

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`：旧记录获得视觉与推理能力且用户设置保留，每种选择生成预期的请求体。
- Regression — `src/main/ai/runtime/piDurable/PiDurableRuntimeConnection.test.ts`：附图以内联方式到达视觉模型，纯文本模型只收到路径。
- Regression — `packages/agent-runtime-pi-durable/tests/followups.test.ts`：排队的追加消息保留图片。
