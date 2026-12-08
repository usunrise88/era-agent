# Agent Note: 从自有 GitHub releases 更新 Era Agent（含便携版）

Status: implemented

[English](2026-11-30-era-agent-updates.md) | 中文

## Problem

便携版完全不会更新：服务跳过检查，“关于”页面隐藏了相关控件。预发布渠道报错 `ERR_UPDATER_NO_PUBLISHED_VERSIONS`，因为 electron-updater 只能从 semver 标签识别预发布，而 Era 的标签是 `era-v…`。版本历史来自 `releases.cherry-ai.com`，请求带着本机的 `Client-Id`；“新功能”显示的是 Cherry Studio 的说明。选择某个版本时会把约 300 MB 读入内存，只校验大小，并且不经确认就打开安装程序。

## Decision

**只为故障渠道提供新的 provider。** 稳定渠道仍使用 electron-updater 内置的 GitHub provider，已安装的版本用的就是它。`EraReleaseProvider` 从 releases API 读取 `era-v` 标签，服务于预发布渠道和任意指定版本。标签格式和资源文件名保持不变；发布工作流现在会把带后缀的版本标记为 GitHub pre-release，使其不会成为 `releases/latest`。

**便携版下载到自身旁边，并从新文件重启。** 发布的可执行文件以流方式写到当前文件旁，按 GitHub 给出的资源 SHA-256 摘要校验，通过后才使用最终文件名。`application.quitAndStart` 正常关闭应用，由 Electron 的 relauncher 在旧进程退出后启动新文件。`data` 按文件夹定位，因此原样保留。用户不要求就不下载任何内容。

**所有方向共用一个窗口。** 通知卡片、顶部按钮、“关于”页面和版本列表打开同一个对话框。下载前确认，目标版本更旧时给出警告，显示进度，重启时应用。便携版升级只有在窗口仍打开且没有智能体任务运行时才自动重启。

**用户选定的版本保持不变。** 当选定版本或便携版下载尚未应用时，定时检查不做任何事，避免替换“重启”将要应用的文件。手动检查或切换渠道会放弃该选择。

**Era 只匿名访问 GitHub。** 版本历史、升级说明、“新功能”和诊断探测都使用本仓库的 releases。更新请求不带 `Client-Id`、地区或版本类型字段，electron-updater 针对每次安装生成的 `x-user-staging-id` 被替换为全零 UUID。更新检查不发送分析事件。

**每个平台只提供自己的安装包。** Linux x64 发布 AppImage 和 deb，并附带 `latest-linux.yml`。版本列表只提供带有当前平台安装包的发布；只有 Windows 和 Linux 构建都通过后才发布。electron-updater 替换 AppImage（文件名带版本号时会改名），deb 则通过系统的提权提示安装。

## Alternatives considered

- 改用 semver 标签（`vX.Y.Z`）可让内置 provider 识别预发布，但会改变已安装版本和旧版本选择器依赖的发布结构。
- 稳定渠道也改用自定义 provider，会让每个用户摆脱坏版本的唯一途径依赖新代码和有限流的 API。
- 原地替换便携版可执行文件能保留快捷方式，但需要一个等待、改名和回滚的辅助脚本。已打补丁的 `PortableUpdater` 正是如此，但它要求 Authenticode 签名，而 Era 构建没有签名。
- 只发带链接的通知是无法信任重启时的后备方案。启动器每次启动都解压到独立文件夹，应用本来就这样重启便携版，所以可以信任。
- 用 electron-updater 的下载器下载便携版会走它自己的会话，该会话忽略应用内配置的代理。

## Consequences

- 0.4.0 及更早版本的预发布渠道仍然不可用，需先通过稳定渠道更新。
- 旧的便携版文件会保留，需手动删除；快捷方式和任务栏固定项仍会打开它。
- 新便携版首次启动要解压安装包，期间一段时间没有任何显示。
- releases API 对每个地址的匿名请求限制为每小时 60 次。预发布渠道、版本历史和版本列表使用它；稳定渠道检查不使用。
- 回退后，旧版本会再次提示新版本；开启自动更新的安装版还会自动下载它。
- `streamToFileVerified` 移到了 `src/main/utils`，`Application` 新增了 `quitAndStart`。
- 尚未在 Windows 上实际验证重启，也未验证 Linux 上的 deb 更新。

## Verification

- Regression — `src/main/services/eraUpdate/__tests__/EraReleaseProvider.test.ts`：electron-updater 对接虚构的发布源；`era-v` 标签上的稳定渠道、预发布、指定旧版本及其 blockmap、缺少元数据的发布。
- Regression — `src/main/services/eraUpdate/__tests__/portableDownload.test.ts`：流式写盘、校验后才命名、校验失败或取消后不留文件。
- Regression — `src/main/services/__tests__/AppUpdaterService.era.test.ts`：不带标识符、不访问 Cherry，便携版仅按需下载，待应用的选择不受定时检查影响。
- Regression — `src/renderer/components/EraUpdate/__tests__/EraUpdateDialog.test.tsx`：确认、降级警告、进度、错误，以及便携版何时可自行重启。
- Regression — `scripts/__tests__/era-release.test.ts`：推送的 rc 标签以 pre-release 发布。
