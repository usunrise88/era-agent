# Agent Note: 安装版 Era 使用自己的数据文件夹，并通过一次复制来填充

Status: implemented

[English](2026-12-01-era-own-data-folders.md) | 中文

## 问题

Electron 以打包后 `package.json` 中的 `name` 命名 userData，而该值仍是 `CherryStudio`；Era 构建配置里的 `productName` 到不了那里（已在发布的 0.4.1 `app.asar` 中确认）。因此安装版 Era 与 Cherry Studio 共用：包含数据库的 userData 文件夹、包含 BootConfig 和 MCP 令牌的主目录文件夹、临时文件夹、单实例锁，运行时还使用 Cherry 的 AppUserModelId（它也决定开机自启项的名称）。把它们分开就意味着要迁移可能与 Cherry Studio 混在一起的用户数据。

## 决策

**只改文件夹，不改应用名称。** `app.getName()` 仍决定 macOS Keychain 项、Linux 密钥库和 User-Agent。安装版 Era 显式设置 `userData`、日志、主目录和临时目录（`BrandProfile.ownDataDirs`：`EraAgent`、`.era-agent`），并使用自己的 AppUserModelId。便携版、Cherry 版、开发运行和 `--user-data-dir` 启动保持不变。

**只复制，不移动。** 旧文件夹只读；Cherry Studio 继续使用它们。用户自选的 `app.user_data_path` 原地保留，只复制主目录文件夹。

**只在安装版 Era 用过时复制。** 数据库名称是共用的，因此判断依据是 Cherry Studio 绝不会写入的内容：`version.log` 中的 `0.x` 安装版记录（Era 的每个版本都是 `0.x`，Cherry 的版本记录从 1.7 开始），或 Dialogist ID 凭据文件。混合数据整体复制。没有任何标志时，新文件夹从空白开始。

**在任何服务启动前完成一个事务。** 本次启动持有旧文件夹的单实例锁，复制到暂存文件夹，确认源数据未变化且副本完整，改写已存路径，执行 `integrity_check`，最后重命名到位；带有 `profile.json` 的主目录文件夹即提交点。任何失败都保留旧文件夹并说明原因。

**只在副本中改写路径，受管智能体工作区除外。** 位于旧文件夹下的路径字符串会被指向新位置。`relocateSystemWorkspaces` 本来就会连同 Claude 和 Pi 的历史一起迁移受管工作区，并靠旧路径识别它们，因此这些行及其检查点交给它处理。

**`Local State` 随 userData 一起复制。** 在 Windows 上它保存 `safeStorage` 密钥；缺少它就无法解密已保存的令牌。

## 考虑过的替代方案

- 重命名包会移动文件夹，同时改变 Keychain 项、User-Agent 和其他由名称派生的值，而且没有先复制的时机。
- 移动而非复制会拿走 Cherry Studio 的数据，失败时还会丢数据。
- 读取数据库来识别 Era 数据，会打开可能被其他进程占用的数据库，而打开它可能改变其文件。
- 只切换 userData 而不改写路径，Era 仍会写入共享文件夹。
- 交给面向用户的数据目录迁移功能，不会迁移主目录文件夹，也不会改写路径。

## 影响

- 在用户删除旧副本之前数据存在两份；Era 从不删除旧副本。
- 回退到 0.4.1 看到的是复制前的数据。之后在旧版本中所做的工作，在下次升级时不会带过来。版本选择窗口会提示这一点。
- 通过工具管理器安装的受管工具自身保存绝对路径，可能需要重新安装。
- 此前导出到 `~/.agents/skills` 的技能链接仍指向旧文件夹。
- 仍与 Cherry Studio 共用：Era 在自己的协议之外注册的 `cherrystudio://` 处理器、便携版的主目录文件夹和日志、macOS Keychain 项以及 `~/.agents/skills`。

## 验证

- 回归 — `src/main/core/paths/__tests__/dataProfile.test.ts`：Era 数据标志、全新安装、提交、中断、用户自选文件夹、待执行的数据迁移，以及便携版、开发版和 Cherry 版。
- 回归 — `src/main/services/userDataRelocation/__tests__/ownProfileMigration.test.ts`：源数据不变、文件夹被占用、空间不足、数据库损坏、并发写入、中断以及重启参数。
- 回归 — `src/main/services/userDataRelocation/__tests__/profileDatabases.test.ts`：在迁移后的表结构上改写路径，以及受管工作区的例外。
- 未在 Windows 上验证。
