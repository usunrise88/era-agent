# Agent Note: Installed Era keeps its own data folders, filled once by copying

Status: implemented

English | [中文](2026-12-01-era-own-data-folders.zh.md)

## Problem

Electron names userData after `name` in the packaged `package.json`, which stays `CherryStudio`; `productName` of the Era builder config never reaches it (confirmed in the published 0.4.1 `app.asar`). Installed Era therefore shared with Cherry Studio the userData folder with its database, the home folder with BootConfig and MCP tokens, the temporary folder, the single-instance lock, and at runtime Cherry's AppUserModelId, which also names the autostart entry. Moving it means moving user data that may be mixed with Cherry Studio's.

## Decision

**Only the folders change; the app name does not.** `app.getName()` still keys the macOS Keychain item, the Linux key store and the User-Agent. Installed Era sets `userData`, logs, home and temp explicitly (`BrandProfile.ownDataDirs`: `EraAgent`, `.era-agent`) and its own AppUserModelId. Portable, Cherry, dev and `--user-data-dir` launches are unchanged.

**Copy, never move.** The old folders are read only; Cherry Studio keeps using them. A user-chosen `app.user_data_path` stays where it is and only the home folder is copied.

**Copy only what installed Era touched.** The database name is shared, so the signs are ones Cherry Studio never writes: a `0.x` install line in `version.log` (every Era release is `0.x`, Cherry's version log starts at 1.7) or a Dialogist ID credentials file. Mixed data is copied whole. Without a sign the new folders start empty.

**One transaction before any service starts.** The launch holds the old folder's single-instance lock, copies into stage folders, checks that the source did not change and the copy is complete, rewrites stored paths, runs `integrity_check`, and renames into place; the home folder with `profile.json` is the commit. Any failure keeps the old folders and says why.

**Paths are rewritten in the copy, except managed agent workspaces.** A stored string that is a path under an old folder is repointed. `relocateSystemWorkspaces` already moves managed workspaces together with their Claude and Pi history and recognizes them by the old path, so those rows and their checkpoints are left to it.

**`Local State` travels with userData.** On Windows it holds the `safeStorage` key; without it saved tokens cannot be decrypted.

## Alternatives considered

- Renaming the package would move the folder, and with it the Keychain item, the User-Agent and other name-derived values, with no point at which to copy first.
- Moving instead of copying would take Cherry Studio's data away, and a failure would lose data.
- Reading the database to detect Era data would open a database another process may hold, and opening it can change its files.
- Switching userData without rewriting paths would keep Era writing into the shared folder.
- Leaving the copy to the user-facing relocation would not move the home folder or rewrite paths.

## Consequences

- The data exists twice until the user removes the old copy; Era never does.
- Rolling back to 0.4.1 shows the data as it was before the copy. Work done there afterwards is not carried over on the next upgrade. The version picker says so.
- Managed tools installed through the tool manager hold absolute paths of their own and may need reinstalling.
- Skill links previously exported to `~/.agents/skills` keep pointing into the old folder.
- Still shared with Cherry Studio: the `cherrystudio://` handler Era registers beside its own, the portable build's home folder and logs, the macOS Keychain item and `~/.agents/skills`.

## Verification

- Regression — `src/main/core/paths/__tests__/dataProfile.test.ts`: the signs of Era data, clean install, commit, interruption, user-chosen folder, pending relocation, portable, dev and Cherry builds.
- Regression — `src/main/services/userDataRelocation/__tests__/ownProfileMigration.test.ts`: untouched source, busy folder, too little space, damaged database, concurrent writes, interruption and relaunch arguments.
- Regression — `src/main/services/userDataRelocation/__tests__/profileDatabases.test.ts`: rewritten paths on the migrated schema and the managed-workspace exception.
- Not verified on Windows.
