# Agent Note: Era keeps its own data folders, filled once by copying

Status: implemented

English | [中文](2026-12-01-era-own-data-folders.zh.md)

## Problem

Electron names userData after `name` in the packaged `package.json`, which stays `CherryStudio`; `productName` of the Era builder config never reaches it (confirmed in the published 0.4.1 `app.asar`). Installed Era therefore shared with Cherry Studio the userData folder with its database, the home folder with BootConfig and MCP tokens, the temporary folder, the single-instance lock, and at runtime Cherry's AppUserModelId, which also names the autostart entry. Moving it means moving user data that may be mixed with Cherry Studio's. Portable Era kept its database in `data`, but shared the home folder, logs, temporary folder and AppUserModelId, so turning autostart off in portable Era removed Cherry Studio's entry.

## Decision

**Only the folders change; the app name does not.** `app.getName()` still keys the macOS Keychain item, the Linux key store and the User-Agent. Installed Era sets `userData`, logs, home and temp explicitly (`BrandProfile.ownDataDirs`: `EraAgent`, `.era-agent`) and its own AppUserModelId. Cherry, dev and `--user-data-dir` launches are unchanged.

**Portable keeps `data` and gets everything else of its own:** the home folder `era-agent-home` beside it, `data/logs`, `%TEMP%\EraAgentPortable` and the AppUserModelId `<appId>.portable`, so installed and portable Era on one machine share nothing. The home folder is per portable folder, not per Windows user: a fresh copy tried in another folder cannot mark a shared home as already moved before the real copy gets to it.

**Copy, never move.** The old folders are read only; Cherry Studio keeps using them. A user-chosen `app.user_data_path` stays where it is and only the home folder is copied.

**Copy only what Era touched.** The database name is shared, so the signs are ones Cherry Studio never writes: a `0.x` line in `version.log` for an install, or for portable any packaged line (every Era release is `0.x`, Cherry's version log starts at 1.7), or a Dialogist ID credentials file. Mixed data is copied whole. Without a sign the new folders start empty.

**One transaction before any service starts.** The launch holds the old folder's single-instance lock, copies into stage folders, checks that the source did not change and the copy is complete, rewrites stored paths, runs `integrity_check` on the app database, and renames into place; the home folder with `profile.json` is the commit. Any failure keeps the old folders and says why. Cleaning up removes the marker of an unfinished folder last, because a half-removed copy without it would be taken for the profile, and renames wait about 20 seconds for a virus scanner.

**Paths are rewritten in the copy, except managed agent workspaces.** A stored string that is a path under an old folder is repointed. `relocateSystemWorkspaces` already moves managed workspaces together with their Claude and Pi history and recognizes them by the old path, so those rows and their checkpoints are left to it.

**Portable's stored paths are rewritten after the commit, not in the copy.** Its database stays in place, so rewriting it during the copy could leave it naming a home folder that was never committed. The next launch rewrites it in one transaction before any service opens it; a failure keeps paths that still resolve and is retried.

**Autostart entries are removed only by executable.** Up to 0.4.1 Era registered under Cherry Studio's name. Only an entry that starts an Era executable is removed: the running one, or for portable any Era release file beside it. Going back below 0.4.2 first removes the entry under Era's own name.

**`cherrystudio://` is left to Cherry Studio.** Era registers only `era-agent://`, and at start removes a `cherrystudio://` registration only where it names an Era executable (Electron's removal compares the whole command). Era packages claim it on no platform. The flows that return over it have nowhere to return to: the Nutstore panel stays only for an account connected earlier (others use WebDAV with an app password), PPIO sign-in belongs to a provider Era already hides, and other sites' "add to Cherry Studio" links open Cherry Studio, so a provider or MCP server from them is added by hand.

**On Linux the system-wide names are Era's too.** The deb package and desktop file are `era-agent`, the window class is `EraAgent`, and the autostart entry and the AppImage's profile key use Era's name, so Era never edits Cherry Studio's entry or picks up its chosen data folder. Cherry Studio had no Linux Era data to copy: Linux builds start with 0.4.4.

**`Local State` travels with userData.** On Windows it holds the `safeStorage` key; without it saved tokens cannot be decrypted.

## Alternatives considered

- Renaming the package would move the folder, and with it the Keychain item, the User-Agent and other name-derived values, with no point at which to copy first.
- Moving instead of copying would take Cherry Studio's data away, and a failure would lose data.
- Reading the database to detect Era data would open a database another process may hold, and opening it can change its files.
- Switching userData without rewriting paths would keep Era writing into the shared folder.
- Leaving the copy to the user-facing relocation would not move the home folder or rewrite paths.

## Consequences

- The data exists twice until the user removes the old copy; Era never does.
- Symbolic links and junctions are followed: what they lead to is copied, however large, and the new folders hold a real folder instead of the link. A link to a drive that is not connected is left out.
- Rolling back to 0.4.1 shows installed data as it was before the copy. Portable keeps `data`, so only the home folder's contents (MCP sign-ins and memory, launch settings) are as before. Work done in the old folders is not carried over on the next upgrade. The version picker says so.
- A portable Era moved without its `era-agent-home` folder loses MCP sign-ins and memory. A portable executable renamed by the user keeps its old autostart entry under Cherry Studio's name.
- A portable Cherry Studio in the same folder still shares `data` with Era, as before.
- Managed tools installed through the tool manager hold absolute paths of their own and may need reinstalling.
- Skill links previously exported to `~/.agents/skills` keep pointing into the old folder.
- Still shared with Cherry Studio: the macOS Keychain item and `~/.agents/skills`.
- A `cherrystudio://` registration naming an old portable executable that was deleted stays behind, pointing at nothing, until Cherry Studio registers its own.

## Verification

- Regression — `src/main/core/paths/__tests__/dataProfile.test.ts`: the signs of Era data, clean install, commit, interruption, user-chosen folder, pending relocation, portable, dev and Cherry builds.
- Regression — `src/main/services/__tests__/AppService.test.ts`: only an Era executable's autostart entry is removed.
- Regression — `src/main/services/protocol/__tests__/ProtocolService.test.ts`, `scripts/__tests__/era-release.test.ts` and `src/renderer/pages/settings/DataSettings/__tests__/DataSettings.test.tsx`: the link scheme left to Cherry Studio.
- Regression — `src/main/services/userDataRelocation/__tests__/ownProfileMigration.test.ts`: untouched source, busy folder, too little space, damaged database, concurrent writes, a held rename, a half-done cleanup, interruption and relaunch arguments, and for portable the untouched data folder, the later path rewrite and its retry.
- Regression — `src/main/services/userDataRelocation/__tests__/profileDatabases.test.ts`: rewritten paths on the migrated schema and the managed-workspace exception.
- Not verified on Windows.
