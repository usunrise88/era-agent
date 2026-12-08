# Agent Note: Update Era Agent from its own GitHub releases, portable included

Status: implemented

English | [中文](2026-11-30-era-agent-updates.zh.md)

## Problem

The portable build did not update at all: the service skipped its checks and About hid the controls. The pre-release channel failed with `ERR_UPDATER_NO_PUBLISHED_VERSIONS`, because electron-updater reads pre-releases only from semver tags and Era tags are `era-v…`. Release history came from `releases.cherry-ai.com` with the install's `Client-Id`, and "What's new" showed Cherry Studio's notes. Picking a version downloaded some 300 MB into memory, checked only its size and opened the installer without confirmation.

## Decision

**Only the broken channel gets a new provider.** The stable channel stays on electron-updater's built-in GitHub provider, which installed builds already use. `EraReleaseProvider` reads `era-v` tags from the releases API and serves the pre-release channel and any chosen version. The tag format and asset names do not change; the release workflow now marks a suffixed version as a GitHub pre-release so it cannot become `releases/latest`.

**The portable build downloads beside itself and restarts from the new file.** The published executable is streamed next to the running one, verified against GitHub's SHA-256 asset digest, and takes its name only then. `application.quitAndStart` shuts down gracefully and lets Electron's relauncher start it after the old process has exited. `data` is resolved from the folder, so it carries over. Nothing is downloaded until the user asks.

**One window for every direction.** The notification card, the header button, About and the version list open the same dialog. It confirms before downloading, warns when the target is older, shows progress, and applies on restart. A portable upgrade restarts by itself only if the window is still open and no agent task is running.

**A chosen version holds.** While a picked or portable download is pending, scheduled checks do nothing, so they cannot swap the file that "Restart" will apply. A manual check or a channel change drops the choice.

**Era asks GitHub only, anonymously.** History, upgrade notes, "What's new" and the doctor's probe use the repository's releases. Update requests carry no `Client-Id`, region or edition fields, and electron-updater's per-install `x-user-staging-id` is replaced with a nil UUID. Update checks send no analytics event.

**Each platform is offered its own package.** Linux x64 ships an AppImage and a deb with `latest-linux.yml`. The version list offers only releases that carry a package for the running one, and the release is published only after the Windows and Linux builds both pass. electron-updater replaces the AppImage (renaming a file whose name holds a version) and installs a deb through the system's privilege prompt.

## Alternatives considered

- Semver tags (`vX.Y.Z`) would let the built-in provider read pre-releases, but would change the release layout that installed builds and the previous version picker depend on.
- The custom provider for the stable channel too would put every user's only way out of a bad build on new code and the rate-limited API.
- Replacing the portable executable in place keeps shortcuts working, but needs a helper script that waits, renames and restores. The patched `PortableUpdater` does that and requires an Authenticode signature, which Era builds do not have.
- Only notifying with a link was the fallback if a restart could not be trusted. The launcher extracts every start into its own folder and the app already relaunches portable builds this way, so it can.
- electron-updater's downloader for the portable file would use its own session, which ignores the proxy configured in the app.

## Consequences

- Builds up to 0.4.0 keep the broken pre-release channel until they update through the stable one.
- The old portable file stays and has to be deleted by hand; shortcuts and taskbar pins keep opening it.
- The first start of a new portable file extracts the package and shows nothing for a while.
- The releases API allows 60 anonymous requests an hour per address. The pre-release channel, history and the version list use it; the stable check does not.
- After going back, the older build offers the newer version again, and an installed one downloads it by itself while automatic updates are on.
- `streamToFileVerified` moved to `src/main/utils`, and `Application` gained `quitAndStart`.
- The restart has not been exercised on Windows, nor a deb update on Linux.

## Verification

- Regression — `src/main/services/eraUpdate/__tests__/EraReleaseProvider.test.ts`: electron-updater against an invented feed; stable on `era-v` tags, pre-release, a chosen older version and its block maps, releases without metadata.
- Regression — `src/main/services/eraUpdate/__tests__/portableDownload.test.ts`: streamed to disk, named only once verified, nothing left after a bad checksum or a cancel.
- Regression — `src/main/services/__tests__/AppUpdaterService.era.test.ts`: no identifiers or Cherry requests, portable downloads only on request, a pending choice survives scheduled checks.
- Regression — `src/renderer/components/EraUpdate/__tests__/EraUpdateDialog.test.tsx`: confirmation, downgrade warning, progress, errors and when a portable build may restart by itself.
- Regression — `scripts/__tests__/era-release.test.ts`: a pushed rc tag is published as a pre-release.
