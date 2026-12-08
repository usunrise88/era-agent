---
description: How clients check for updates through the managed release service, with channels and the release history feed, and how the Era build updates from GitHub releases instead
sources:
  - src/main/services/AppUpdaterService.ts
  - src/main/services/eraUpdate
  - src/main/core/paths/dataProfile.ts
  - src/main/services/userDataRelocation/ownProfileMigration.ts
  - electron-builder.era.config.cjs
  - .github/workflows/release-era.yml
  - resources/cherry-studio/release-history.json
  - electron-builder.yml
  - electron-builder.cn.config.cjs
  - dev-app-update.yml
  - package.json
---

# App Update Architecture

## Overview

The sections up to [Era Agent](#era-agent) describe the Cherry Studio build. Era Agent shares the service but asks only GitHub.

Cherry Studio clients check for updates through the managed release service at `https://releases.cherry-ai.com`. The client selects an edition-specific update channel and sends application, edition, client, platform, and region metadata. The release service owns target-version selection, regional mirrors, rollout policy, and required upgrade gateways.

The in-app release history follows the same managed path. Stable release preparation updates `resources/cherry-studio/release-history.json`, the release workflow publishes that generated file as a release asset, and clients fetch `/release-history.json` through the managed release service. The service selects GitHub or GitCode according to the request region. Each build also bundles the file as an offline fallback.

## Update Feed Configuration

- Packaged builds use `publish.url` from `electron-builder.yml`. electron-builder writes this value to the packaged `app-update.yml`.
- Packaged metadata sets `cherryEdition: global` for global packages and `cherryEdition: cn` for China edition packages. Packages built before edition metadata was introduced may omit the marker; the client treats a missing marker as `global` for compatibility.
- Development builds set `forceDevUpdateConfig = true`, so electron-updater reads `dev-app-update.yml` from the repository root. The default development feed is `http://127.0.0.1:3378`.
- `CHERRY_EDITION` selects the main-process and renderer edition during development. Use `pnpm dev:cn` for China edition development, or run `pnpm build:cn` followed by `pnpm start:cn` to preview a China renderer build; matching the build and start commands keeps both processes on the same edition.
- `global` and `cn` are the only supported explicit edition values. For any other `cherryEdition` or development `CHERRY_EDITION` value, the application logs the configuration error and exits during startup instead of falling back to another edition.
- Production base URL changes take effect through the build configuration in newly produced application builds. The client does not override the packaged feed URL at runtime.

## Channels

The global and China editions use separate electron-updater channels:

- `latest` / `latest-cn`: stable release channels.
- `rc` / `rc-cn`: release candidate channels.
- `beta` / `beta-cn`: beta release channels.

When the test plan is disabled, the client selects its edition's stable channel. When it is enabled, the client uses the edition-specific RC or Beta channel selected in settings. Edition comes from packaged metadata and is independent of `X-Region`, so changing network region cannot move an installation between product update channels.

## Request Contract

Before each update check, the client preserves existing updater headers and sets these values:

| Header | Value |
| --- | --- |
| `Client-Id` | Persistent client identifier |
| `App-Name` | Application name |
| `App-Version` | Installed version with a `v` prefix |
| `OS` | `process.platform` value |
| `X-Edition` | `cn` for the China package, otherwise `global` |
| `X-Region` | `cn` for China, otherwise `global` |
| `User-Agent` | Generated Cherry Studio user agent |
| `Cache-Control` | `no-cache` |

The selected electron-updater channel determines which edition-specific manifest the client requests; no separate release-channel header is sent.

Update checks run independently of account session recovery. The CN macOS compatibility package uses the CN stable feed with `X-Desktop-Update-Bridge: cn-macos`, preserving the stored preview-channel preference. Releases selects a newer compatible target.

## Differential Downloads

NSIS builds generate differential packages and companion `.blockmap` assets. The existing release workflow uploads these assets and mirrors them to GitCode alongside the installers. Global, China edition and development generic feeds use single-range requests (`useMultipleRangeRequest: false`); HTTP 206 support does not imply multipart-range support.

The client enables electron-updater's native differential downloader while keeping the existing managed feed, target-version selection and regional mirror routing. Where the platform updater supports differential downloading, it reuses its cached base and fetches changed ranges to reconstruct a complete package. Missing blockmaps, missing base packages or differential download errors fall back to the updater's full download path. Existing installations without usable base metadata may need a full update before benefiting from differential downloads.

Both old and new version blockmap URLs must remain available through the existing download routes. Validate redirects and Range responses on GitHub and GitCode before rollout; an installer accepting Range requests alone is insufficient. This change reduces download traffic, not the full extraction/replacement work performed after application exit. It does not change installer identity, data migration or the explicit installation action.

## Check Lifecycle

Manual checks are available in development and packaged, non-portable builds. Portable builds do not perform update checks. Packaged, non-portable builds also schedule automatic checks in the main process. Successful checks return to the normal cadence, while failed scheduled checks use exponential backoff before retrying. Update events and download progress continue to reach the main window through IpcApi.

The main process compares a `not_available` result's feed target with the installed version. When the two differ — a withdrawn or stale feed naming an older target, or a staged rollout not yet offered — the result is treated as withheld rather than current: the main process logs both versions, and a manual check offers the GitHub Releases download instead of the up-to-date message. Only `isCurrent` is sent to the renderer. A prerelease install is treated as current unless the feed advertises a newer version; missing or unparseable feed versions are treated as current. Background checks stay silent.

## Upgrade Release Notes

For stable upgrades from x to y, About settings and the installation dialog request `app.updater.upgrade_notes.get`. The main process derives x from the installed application and selects managed history records in `(x, y]`, sorted by semantic version. This read does not query the latest release or trigger an update check or download. Prerelease upgrades continue to show their target notes because the history feed contains only stable releases.

With multiple available versions, both surfaces show a descending version timeline with every release collapsed initially. A single available version shows its full notes directly, without range/count metadata, a timeline, or a version toggle. Loading/failure status and retry remain available in either layout. Each row expands independently to show its complete localized Markdown, preserving headings, notices, code, links, and footnotes in the originating release's scope. The installed version marks the end of the timeline. There is no cross-version entry deduplication, category overview, or original-notes toggle. Retry and language changes preserve expanded rows; changing the target resets them.

History loading and failure never disable installation. Available target notes remain visible during loading and serve as fallback when managed history is unavailable or lacks the target. A failed request offers retry; a missing target without fallback is reported separately. The interface omits separate range summaries and loaded-version counts and does not promise publisher completeness. The standalone history page keeps its existing latest-release and bundled fallback behavior.

## Era Agent

Era publishes to the GitHub releases of `usunrise88/era-agent` and never asks `releases.cherry-ai.com`. Its update requests carry only `User-Agent`, `Cache-Control` and a nil `x-user-staging-id` (electron-updater would otherwise send a per-install UUID); there is no `Client-Id`, region lookup or update analytics event.

Downloaded updates and the installer copy used for differential downloads live in `%LOCALAPPDATA%\era-agent-updater`. electron-builder would derive `cherrystudio-updater` from the package name, which Era shares with Cherry Studio, so `scripts/packaging/era-before-pack.js` overrides the name for both `app-update.yml` and the NSIS installer. Updating from 0.4.1 works because the running build downloads into its own old folder and only the installed one reads the new name; its first differential download has no cached installer there and the old folder is left in place. On Linux the same name gives `~/.cache/era-agent-updater`.

### Data folders

Since 0.4.2 Era, installed and portable, keeps apart from Cherry Studio. Cherry builds, dev runs and `--user-data-dir` are unchanged. `<dir>` is the folder holding the portable executable.

| | Up to 0.4.1, shared with Cherry Studio | Installed since 0.4.2 | Portable since 0.4.2 |
| --- | --- | --- | --- |
| userData (database, files, sign-in, Chromium state) | `%APPDATA%\CherryStudio`, portable `<dir>\data` | `%APPDATA%\EraAgent` | `<dir>\data`, unchanged |
| Logs | `%APPDATA%\CherryStudio\logs` | `%APPDATA%\EraAgent\logs` | `<dir>\data\logs` |
| Home (BootConfig, MCP tokens and memory, binaries) | `~/.cherrystudio` | `~/.era-agent` | `<dir>\era-agent-home` |
| Temporary files | `%TEMP%\CherryStudio` | `%TEMP%\EraAgent` | `%TEMP%\EraAgentPortable` |
| AppUserModelId, autostart entry | `com.kangfenmao.CherryStudio` | `ru.era-platform.agent` | `ru.era-platform.agent.portable` |

Installed and portable Era share none of these, so they run side by side. Move or back up a portable Era as the whole folder: `data` without `era-agent-home` loses MCP sign-ins and memory.

Linux packages, published since 0.4.4, start in their own folders: userData `~/.config/EraAgent`, home `~/.era-agent`, temporary files `/tmp/EraAgent`. The deb package, executable and desktop entry are `era-agent`, the window class is `EraAgent`, autostart writes `~/.config/autostart/era-agent.desktop`, and an AppImage keys its chosen data folder as `era-agent.appimage`. None of these are Cherry Studio's.

A folder the user chose (`app.user_data_path`) stays; only the home folder moves. Data is copied once, at the first launch that finds Era's own traces: a `0.x` run of that build type in `version.log` (portable also accepts an install line), or a Dialogist ID credentials file. Without them the new folders start empty. The old folders are never written to or removed; [the relocation service](../../../src/main/services/userDataRelocation/README.md#own-profile-migration) describes the copy.

Going back to a version before 0.4.2 returns to the old folders. Installed Era shows the data as it was before the copy. Portable keeps `data`, so chats and sign-in stay, while MCP sign-ins and memory are those from before the copy. Nothing done in the old folders is carried over on the next upgrade. The version picker warns about this, and removes the autostart entry the old version could not.

### Release layout

Installed builds read this layout, so it does not change:

- Tags are `era-vX.Y.Z[-rc.N]`.
- Windows assets are `Era-Agent-<version>-win-x64-setup.exe` with its `.blockmap`, `Era-Agent-<version>-win-x64-portable.exe` and `latest.yml`.
- Linux assets are `Era-Agent-<version>-linux-x64.AppImage`, `Era-Agent-<version>-linux-x64.deb` and `latest-linux.yml`.
- The release is published only after both platforms have built.
- `release-era.yml` marks a version with a pre-release suffix as a GitHub pre-release, which keeps it out of `releases/latest`.
- The release text up to `### Возможности` or `### Артефакты` is the version's notes.

### Channels

The stable channel uses electron-updater's built-in GitHub provider. That provider reads pre-releases only from semver tags and cannot read `era-v…`, so the pre-release channel uses `EraReleaseProvider`, which takes the highest version with the platform's manifest (`latest.yml`, or `latest-linux.yml`) from the releases API. Builds up to 0.4.0 still have the built-in provider: their pre-release channel finds nothing until they update through the stable one.

### Downloading and applying

A version is offered from the update check or picked in About, newer or older; the update window confirms it before anything is downloaded by hand. A Linux build lists only releases that have its kind of package.

- **Installed:** electron-updater downloads to disk, verifies the SHA-512 of `latest.yml` and runs the installer on restart. A found update still downloads by itself. A picked version points the updater at that release alone, and scheduled checks wait until the user checks again.
- **Linux:** the same electron-updater path. An AppImage replaces its own file on restart, and a file name that holds a version takes the new one, so shortcuts the user made to the old name stop working; a deb is installed with `dpkg`, which asks for an administrator password.
- **Portable:** nothing is downloaded until asked. The published executable is streamed next to the running one, verified against the SHA-256 digest GitHub reports for the asset, and given its real name only then. Restarting quits gracefully and starts the new file (`application.quitAndStart`).

The portable restart relies on how electron-builder builds the target: the launcher extracts each start into a new temporary folder (`unpackDirName: true`), `data` is resolved from the launcher's folder rather than its file name, and Electron's relauncher starts the new launcher only after the old process has exited and released the single-instance lock. The old file stays, so a new build that does not start is recoverable. Autostart and the protocol handler are registered again at every start; shortcuts and taskbar pins the user made keep pointing at the old file.

### Release history

"What's new", upgrade notes and the version list come from the releases API (30 newest). The built-in fallback is `build/brand/era/release-notes.md`; Era bundles carry no Cherry Studio history.

