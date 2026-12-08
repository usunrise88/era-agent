# Agent Note: Era 使用自己的数据文件夹，并通过一次复制来填充

Status: implemented

[English](2026-12-01-era-own-data-folders.md) | 中文

## 问题

Electron 以打包后 `package.json` 中的 `name` 命名 userData，而该值仍是 `CherryStudio`；Era 构建配置里的 `productName` 到不了那里（已在发布的 0.4.1 `app.asar` 中确认）。因此安装版 Era 与 Cherry Studio 共用：包含数据库的 userData 文件夹、包含 BootConfig 和 MCP 令牌的主目录文件夹、临时文件夹、单实例锁，运行时还使用 Cherry 的 AppUserModelId（它也决定开机自启项的名称）。把它们分开就意味着要迁移可能与 Cherry Studio 混在一起的用户数据。便携版 Era 的数据库放在 `data` 中，但仍共用主目录文件夹、日志、临时文件夹和 AppUserModelId，因此在便携版 Era 中关闭开机自启会删除 Cherry Studio 的自启项。

## 决策

**只改文件夹，不改应用名称。** `app.getName()` 仍决定 macOS Keychain 项、Linux 密钥库和 User-Agent。安装版 Era 显式设置 `userData`、日志、主目录和临时目录（`BrandProfile.ownDataDirs`：`EraAgent`、`.era-agent`），并使用自己的 AppUserModelId。Cherry 版、开发运行和 `--user-data-dir` 启动保持不变。

**便携版保留 `data`，其余全部独立：** 它旁边的主目录文件夹 `era-agent-home`、`data/logs`、`%TEMP%\EraAgentPortable` 以及 AppUserModelId `<appId>.portable`，因此同一台机器上的安装版和便携版 Era 不共用任何内容。主目录文件夹按便携版所在文件夹区分，而不是按 Windows 用户区分：在另一个文件夹里试用的全新副本，不会在真正的副本迁移之前把共享主目录标记为已迁移。

**只复制，不移动。** 旧文件夹只读；Cherry Studio 继续使用它们。用户自选的 `app.user_data_path` 原地保留，只复制主目录文件夹。

**只在 Era 用过时复制。** 数据库名称是共用的，因此判断依据是 Cherry Studio 绝不会写入的内容：`version.log` 中的 `0.x` 记录（安装版只认安装记录，便携版认任意打包版记录；Era 的每个版本都是 `0.x`，Cherry 的版本记录从 1.7 开始），或 Dialogist ID 凭据文件。混合数据整体复制。没有任何标志时，新文件夹从空白开始。

**在任何服务启动前完成一个事务。** 本次启动持有旧文件夹的单实例锁，复制到暂存文件夹，确认源数据未变化且副本完整，改写已存路径，对应用数据库执行 `integrity_check`，最后重命名到位；带有 `profile.json` 的主目录文件夹即提交点。任何失败都保留旧文件夹并说明原因。清理时最后才删除未完成文件夹的标记，因为缺少标记的半删除副本会被当作用户配置；重命名会为杀毒软件等待约 20 秒。

**只在副本中改写路径，受管智能体工作区除外。** 位于旧文件夹下的路径字符串会被指向新位置。`relocateSystemWorkspaces` 本来就会连同 Claude 和 Pi 的历史一起迁移受管工作区，并靠旧路径识别它们，因此这些行及其检查点交给它处理。

**便携版的已存路径在提交之后改写，而不是在副本中改写。** 它的数据库原地不动，复制期间改写可能让数据库指向从未提交的主目录文件夹。下一次启动在任何服务打开数据库之前用一个事务改写；失败时保留仍可解析的旧路径，并在以后重试。

**只按可执行文件删除开机自启项。** 0.4.1 及之前的 Era 以 Cherry Studio 的名称注册。只删除启动 Era 可执行文件的项：正在运行的那个，便携版还包括同一文件夹中的任何 Era 发布文件。回退到 0.4.2 以下版本时，先删除 Era 自己名称下的项。

**`cherrystudio://` 留给 Cherry Studio。** Era 只注册 `era-agent://`，启动时仅当 `cherrystudio://` 注册指向 Era 可执行文件时才删除它（Electron 的删除会比较整条命令）。Era 的安装包在任何平台上都不声明该协议。经由它返回的流程没有返回目标：坚果云面板只为此前已连接的账号保留（其他用户用应用密码通过 WebDAV 连接），PPIO 登录属于 Era 本来就隐藏的服务商，其他网站的“添加到 Cherry Studio”链接会打开 Cherry Studio，其中的服务商或 MCP 服务器需要手动添加。

**Linux 上的系统级名称也属于 Era。** deb 包名和桌面文件是 `era-agent`，窗口类是 `EraAgent`，自启动条目和 AppImage 的配置键使用 Era 的名称，因此 Era 不会改动 Cherry Studio 的条目，也不会沿用它选定的数据目录。没有需要复制的旧 Linux 数据：Linux 版本从 0.4.4 开始。

**`Local State` 随 userData 一起复制。** 在 Windows 上它保存 `safeStorage` 密钥；缺少它就无法解密已保存的令牌。

## 考虑过的替代方案

- 重命名包会移动文件夹，同时改变 Keychain 项、User-Agent 和其他由名称派生的值，而且没有先复制的时机。
- 移动而非复制会拿走 Cherry Studio 的数据，失败时还会丢数据。
- 读取数据库来识别 Era 数据，会打开可能被其他进程占用的数据库，而打开它可能改变其文件。
- 只切换 userData 而不改写路径，Era 仍会写入共享文件夹。
- 交给面向用户的数据目录迁移功能，不会迁移主目录文件夹，也不会改写路径。

## 影响

- 在用户删除旧副本之前数据存在两份；Era 从不删除旧副本。
- 符号链接和目录联接会被跟随：无论多大，其指向的内容都会被复制，新文件夹中得到的是真实文件夹而不是链接。指向未连接驱动器的链接会被略过。
- 回退到 0.4.1 时，安装版看到的是复制前的数据。便携版保留 `data`，因此只有主目录文件夹的内容（MCP 登录与记忆、启动设置）回到复制前的状态。之后在旧文件夹中所做的工作，在下次升级时不会带过来。版本选择窗口会提示这一点。
- 移动便携版时若漏掉 `era-agent-home` 文件夹，会丢失 MCP 登录与记忆。用户改过名的便携版可执行文件，其旧自启项仍保留在 Cherry Studio 名称下。
- 与 Era 放在同一文件夹的便携版 Cherry Studio 仍像以前一样共用 `data`。
- 通过工具管理器安装的受管工具自身保存绝对路径，可能需要重新安装。
- 此前导出到 `~/.agents/skills` 的技能链接仍指向旧文件夹。
- 仍与 Cherry Studio 共用：macOS Keychain 项以及 `~/.agents/skills`。
- 指向已删除的旧便携版可执行文件的 `cherrystudio://` 注册会保留下来（指向不存在的文件），直到 Cherry Studio 注册自己的处理器。

## 验证

- 回归 — `src/main/core/paths/__tests__/dataProfile.test.ts`：Era 数据标志、全新安装、提交、中断、用户自选文件夹、待执行的数据迁移，以及便携版、开发版和 Cherry 版。
- 回归 — `src/main/services/__tests__/AppService.test.ts`：只删除 Era 可执行文件的开机自启项。
- 回归 — `src/main/services/protocol/__tests__/ProtocolService.test.ts`、`scripts/__tests__/era-release.test.ts` 和 `src/renderer/pages/settings/DataSettings/__tests__/DataSettings.test.tsx`：把链接协议留给 Cherry Studio。
- 回归 — `src/main/services/userDataRelocation/__tests__/ownProfileMigration.test.ts`：源数据不变、文件夹被占用、空间不足、数据库损坏、并发写入、重命名被占用、清理只完成一半、中断以及重启参数；便携版还包括数据文件夹保持不变、随后的路径改写及其重试。
- 回归 — `src/main/services/userDataRelocation/__tests__/profileDatabases.test.ts`：在迁移后的表结构上改写路径，以及受管工作区的例外。
- 未在 Windows 上验证。
