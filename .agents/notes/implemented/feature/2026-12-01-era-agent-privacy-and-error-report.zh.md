# Agent Note: Era Agent 不向 Cherry Studio 发送任何数据,错误报告保存为文件

Status: implemented

[English](2026-12-01-era-agent-privacy-and-error-report.md) | 中文

## Problem

Era 继承了 Cherry Studio 的在线服务:发往 `analytics.cherry-ai.com` 和 PostHog 的使用统计、Sentry 崩溃报告、上传到 `api.cherry-ai.com` 的诊断包、公告轮询,以及默认开启的数据收集同意项。更新缓存目录与 Cherry Studio 共用。Era 没有接收报告的地方,而诊断压缩包原样复制日志、链路记录和聊天记录,不移除密钥。

## Decision

**一个品牌特性在每个发送源头关闭 Cherry 的服务。** Era 的 `features.cherryServices` 为 false。数据收集永远视为未同意,因此统计服务不激活;主进程和渲染进程都不初始化 Sentry;公告服务按条件不启用;报告上传客户端拒绝运行;系统诊断不再探测 Cherry 主机;支持智能体不再带 `issue-reporter` 技能。已保存的偏好既不改写也不读取。不再显示同意项、统计开关和客户端 ID。AI 错误诊断不再依赖同意偏好,因为它只在用户点击时调用用户自己的模型。

**报告是文件。** 所有报告入口打开同一个窗口,列出压缩包内容,并保存到用户选择的位置。不发送任何内容。包含消息正文的聊天记录和链路记录默认不包含;不包含时,日志元数据里的请求与回答正文也会删除。压缩包另含不带密钥的设置、构建类型和更新通道。

**所有进入压缩包的内容都经过脱敏。** 应用中已配置的密钥按字面量删除,以密钥命名的字段和请求头按结构删除,已知格式的令牌按模式删除。两个品牌都适用。

**用源码清单守住合并。** 新文件出现 Cherry 或统计服务主机名时,`scripts/__tests__/era-vendor-hosts.test.ts` 会失败;开关被去掉时,`eraVendorServices` 测试会失败。

## Alternatives considered

- 删除这些服务的代码会让每次合并上游都冲突;品牌配置本来就承载这类差异。
- 把默认偏好改为关闭,无法阻止已经保存为开启的安装。
- 在网络层拦截 Cherry 主机拦不住 PostHog 使用的 Node `fetch`,还会悄悄破坏用户主动使用的技能目录。
- 通过改包名来迁移更新缓存目录,会连带改变由包名派生的其他名称;只覆盖这一个取值则不会。
- 只靠模式匹配认不出没有固定格式的服务商密钥。

## Consequences

- 上游对这些服务的测试改为在 Cherry 品牌下运行。
- 脱敏是尽力而为:应用中未配置、没有已知格式、旁边也没有提示性名称的密钥会保留。日志仍含路径、服务器地址和部分错误信息。
- 功能所需的请求保持不变:从 GitHub 或 GitCode 上 Cherry Studio 仓库拉取模型目录、用上游内置令牌向 ipinfo.io 查询出口国家、`skills.cherryin.ai` 的技能目录,以及从 `CherryHQ` 仓库下载模型或运行时。
- 旧版本收到的 Cherry 公告通知会隐藏,直到过期。

## Verification

- Guard — `src/main/services/__tests__/eraVendorServices.test.ts` 与 `src/renderer/services/__tests__/eraVendorServices.test.ts`:在已保存同意的状态下,没有统计客户端、没有 Sentry、没有公告、没有上传;统计用例带 Cherry 品牌对照。
- Guard — `scripts/__tests__/era-vendor-hosts.test.ts`:出现此类主机名的文件的已审阅清单。
- Regression — `src/main/services/diagnostics/__tests__/reportSecrets.test.ts`:在日志、链路记录、聊天记录、设置和描述里放入虚构密钥。
- Regression — `src/renderer/components/feedback/__tests__/ErrorReport.test.tsx`:默认选项、聊天记录警告、保存与在文件夹中显示。
- Regression — `scripts/__tests__/era-release.test.ts`:更新缓存目录名。
- Windows 安装版、便携版和从 0.4.1 升级的路径尚未在 Windows 上验证。
