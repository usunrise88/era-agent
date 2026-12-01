# userDataRelocation

Owns userData relocation end to end: validating a requested target directory, persisting the request, executing the copy/switch on the next launch, committing the new location, and driving the dedicated progress window.

"userData" means Electron's entire OS-level `app.getPath('userData')` tree, handled as one opaque unit (see `core/preboot/README.md` → Term: "userData"). A copy always covers the whole tree — there is no curated "user content only" subset.

## Execution model

Relocation gets a dedicated launch: the request is persisted to BootConfig, the app relaunches, and the next launch — with the previous process fully exited and the source tree quiescent — copies or switches the whole directory, commits, and relaunches into the new location. A relocation launch never continues into lifecycle bootstrap.

## Own-profile migration

Era up to 0.4.1 shared the home folder with Cherry Studio, and installed Era userData too. `core/paths/dataProfile.ts` decides at the earliest import whether this launch still has to copy them; if so, `ownProfileMigration.ts` makes it a dedicated launch that reuses the relocation window.

1. `claimSourceProfile()` takes the single-instance lock of the folder being copied, then points Chromium at a scratch folder, so Cherry Studio or an older Era cannot open the data and nothing is written into it. While another process holds the lock, the user is asked to close it and retry.
2. The folders are listed and free space is checked. Each is copied into `<target>.migrating/payload`; Chromium caches, lock files and the home's `cache` are left out, and symlinks are followed.
3. The source must list the same files, sizes and times after the copy as before, and the copy the same files and sizes.
4. In the copy only, stored paths under the old folders are rewritten (`profileDatabases.ts`) and the app database passes `integrity_check`. Other database files are copied as they are: a damaged one is damaged in the source too, and would block every attempt. Managed agent workspaces keep their old paths on purpose: `relocateSystemWorkspaces` moves them with their native history at startup.
5. userData is renamed into place with a pending marker, then the home folder, which carries `profile.json`. That rename is the commit. Renames are retried for about 20 seconds while a virus scanner holds the copy.

A failure removes the copy, shows the reason and relaunches on the old folders with `--keep-shared-profile`; the next normal start tries again. An interrupted copy is discarded and restarted; after three interruptions in a row the version stays on the old folders. Only folders carrying this code's owner file or pending marker are ever removed, and a work folder that is empty or holds nothing but its owner file. The owner file and the marker are removed last, so a removal that stops halfway is finished by a later launch instead of the copy being taken for the profile. A committed profile drops a leftover marker at start.

A user-chosen userData is not copied or rewritten; only the home folder moves.

Portable keeps its `data` folder, so only the home folder is copied. Its database is the live one, which the copy must not touch: `profile.json` records the old home as `repointFrom`, and the first launch on the new folders checks the database and rewrites those paths in one transaction before anything opens it (`repointStoredPaths()`). If that fails, the old paths still resolve and the next launch tries again.

## Module map

| File | Role |
|---|---|
| `execution.ts` | `runUserDataRelocation()` — launch-time entry owning the whole flow: state read, sessionData isolation, copy/recover/rollback, commit, progress, window driving, relaunch |
| `skillExports.ts` | Retargets owned external skill links after copy promotion and restores them on rollback or interrupted-copy recovery, without lifecycle services |
| `request.ts` | run-time request face: `inspectUserDataRelocationTarget()`, `requestUserDataRelocation()` |
| `validation.ts` | shared path validation: request assertions, protected-tree rules, path primitives |
| `window.ts` | dedicated pre-lifecycle BrowserWindow controller |
| `types.ts` | domain aliases over the shared BootConfig schema |
| `ownProfileMigration.ts` | the own-profile launch: lock, busy dialog, copy transaction, commit, relaunch |
| `profileCopy.ts` | listing, copying, comparing and the free-space check |
| `profileDatabases.ts` | stored-path rewriting and integrity checks on the copy |
| `index.ts` | barrel — the only import surface for code outside this directory |

Internal dependency direction (acyclic): `execution → skillExports, validation, window, types`; `skillExports → validation`; `request → validation, types`; `validation → types`. Externally both faces depend downward on `core/preboot/userDataLocation` and `data/bootConfig`.

## Two faces and the BootConfig contract

| Face | Caller | Entry |
|---|---|---|
| Request (app running) | `ipc/handlers/app.ts` — the IpcApi boundary keeps only `isPackaged` policy + `IpcError` mapping | `inspectUserDataRelocationTarget`, `requestUserDataRelocation` |
| Execution (next launch) | `main.ts` preboot sequence — the only caller | `runUserDataRelocation` |

`temp.user_data_relocation`: request writes `pending`; execution reads it, discards stale requests, overwrites with `failed` on any error, and clears it on commit or on user-confirmed restart from the failed screen. `app.user_data_path`: the commit step writes it; `core/preboot/userDataLocation.ts` reads it when resolving userData on every launch. Both keys are validated against the shared zod schema at the BootConfig load/set boundary.

## Preboot-phase constraints

`runUserDataRelocation()` runs before `application.bootstrap()`; these constraints are intrinsic to that timing, not style choices:

- No lifecycle service exists yet — nothing on the execution path may use `application.get()`.
- The progress window bypasses WindowManager (`window.ts` builds a raw BrowserWindow) and talks over dedicated bare IPC channels (`UserDataRelocationIpcChannels`) with the `simplest.js` preload — IpcApiService never starts during a relocation launch, so none of the IpcApi infrastructure is available. Same pattern as the migration window.
- A pending copy must redirect `sessionData` to a throwaway directory **before** the first `app.whenReady()` await, or Chromium starts writing into the source tree mid-copy.
- An error escaping before the window exists would hard-exit with no UI and replay the still-pending request on every launch — a boot loop. Every failure path therefore degrades to a persisted `failed` state, which the next launch only explains in the error window.
- A relocation launch returns to `main.ts` before `application.bootstrap()`, so it never consumes the path registry's earlier `app.session` snapshot.

## Relocation safety model

Relocation never merges into or clears an arbitrary directory. Copy mode accepts only a missing or empty target. A non-empty target may be selected only in switch mode; files already present there are left unchanged.

Each copy request has a unique task ID. Temporary work trees and promoted targets carry an ownership marker for that task, and recovery removes a tree recursively only when the marker matches. Unknown files, targets without the matching marker, and non-empty aside directories are preserved and make the operation fail safely. Source descendants, source ancestors, filesystem roots, and protected operating-system or application paths are rejected before any target mutation.

After copy promotion, external skill links under `~/.agents/skills` that point to the corresponding skill in the source profile's Claude discovery directory are retargeted to the copied profile before BootConfig commits. User-owned directories and unrelated links are preserved. Commit failure restores the links before removing the copied profile; interrupted-copy recovery also restores links before removing an owned target. The retained source profile therefore cannot keep serving a stale owned export after relocation.

If retargeting and restoration both fail, the promoted profile, ownership marker, and failed relocation state are retained. Continuing from the failure window retries recovery before clearing that state or relaunching; if links still cannot be restored, the profile remains available and the failure window stays open.
