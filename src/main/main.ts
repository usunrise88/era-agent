/**
 * Electron main-process entry — preboot → bootstrap → running.
 *
 * DO NOT add new code here. If you feel the need to, you almost certainly
 * misunderstand the startup timing or service architecture. New services
 * belong in the lifecycle system (see core/lifecycle/); non-removable
 * preboot steps belong in core/preboot/; removable capabilities that must
 * execute at preboot time belong in their nature-home (e.g. services/)
 * and are invoked from here. This file is glue — it should only shrink.
 */

// BootConfig must load before any other import (configures userData path)

import '@main/data/bootConfig'
import { app, protocol } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { MCP_APP_SCHEME_DECLARATION } from '@main/ai/mcp/mcpAppResource'
import { serviceList } from '@main/core/application/serviceRegistry'
import { DATA_PROFILE } from '@main/core/paths/constants'
import { hasOwnDataDirs } from '@main/core/paths/dataProfile'
// Preboot phase — order matters. See core/preboot/README.md.
import { prepareBackupRestoreSession, runBackupRestoreGate } from '@main/core/preboot/backupRestoreGate'
import { configureChromiumFlags } from '@main/core/preboot/chromiumFlags'
import { initCrashTelemetry } from '@main/core/preboot/crashTelemetry'
import { runLegacyUpgradeGate } from '@main/core/preboot/legacyUpgradeGate'
import { requireSingleInstance } from '@main/core/preboot/singleInstance'
import { resolveUserDataLocation } from '@main/core/preboot/userDataLocation'
import { MINI_APP_SCHEME_DECLARATION } from '@main/features/miniApp/runtime/protocol'
import { runDataReset } from '@main/services/dataReset'
import { initSentry } from '@main/services/errorReporting'
import { CHERRY_MEDIA_SCHEME_DECLARATION } from '@main/services/mediaProtocol'
import { configureRemoteDebugging } from '@main/services/remoteDebugging'
import { claimSourceProfile, runOwnProfileMigration, runUserDataRelocation } from '@main/services/userDataRelocation'
import { getApplicationId } from '@main/utils/appEdition'
import { getActiveBrand } from '@shared/utils/brand'

import { registerIpc } from './ipc'
import { splashWindowService } from './services/SplashWindowService'
import { versionService } from './services/VersionService'

// should be the first to resolveUserDataLocation()
resolveUserDataLocation()
if (DATA_PROFILE.kind === 'migrate') claimSourceProfile()
else requireSingleInstance()
configureChromiumFlags()
configureRemoteDebugging()
initCrashTelemetry()
// Freeze the path registry — bootstrap() asserts this completed.
application.initPathRegistry()
const isolatedRestoreSession = prepareBackupRestoreSession()
initSentry()
// Privileged schemes must be declared before the app is ready, and only ONCE per
// process — startApp() itself awaits app.whenReady(), so this cannot move in there.
protocol.registerSchemesAsPrivileged([
  CHERRY_MEDIA_SCHEME_DECLARATION,
  MINI_APP_SCHEME_DECLARATION,
  MCP_APP_SCHEME_DECLARATION
])

const logger = loggerService.withContext('MainEntry')

const startApp = async () => {
  // Startup is the one phase with no window to talk through: without these timings,
  // "nothing happens for a while after the exe starts" is unanswerable from a log.
  const launchedAt = Date.now()
  const sinceLaunch = () => Date.now() - launchedAt

  // A launch that moves the data to its own folder ends in a relaunch, before anything opens it.
  if ((await runOwnProfileMigration()) === 'handled') return

  // Reset before backup, migration, or services open user data.
  runDataReset()
  logger.info('preboot: data reset done', { ms: sinceLaunch() })

  // userData relocation: a pending/failed relocation makes this a dedicated
  // relocation launch (execute or explain, then relaunch) before any service
  // opens files under the source tree. See services/userDataRelocation/README.md.
  const relocationResult = await runUserDataRelocation()
  logger.info('preboot: userData relocation done', { ms: sinceLaunch(), result: relocationResult })
  if (relocationResult === 'handled') return

  // Backup-restore gate: swap in a staged restored DB (if any) before the v2
  // migration gate reads the DB. An isolated restore launch must relaunch
  // before services can use the path registry's original session snapshot.
  const restoreResult = await runBackupRestoreGate(isolatedRestoreSession)
  logger.info('preboot: backup restore gate done', { ms: sinceLaunch(), result: restoreResult })
  if (restoreResult === 'handled') return

  const upgradeResult = await runLegacyUpgradeGate()
  logger.info('preboot: legacy upgrade gate done', { ms: sinceLaunch(), result: upgradeResult })
  if (upgradeResult === 'handled') return

  // The toolkit uses the executable path in development, which can exceed Windows' AUMID limit.
  // Establish the edition identity before bootstrap creates windows or notifications.
  if (process.platform === 'win32') {
    // Installed Era shares no AppUserModelId with Cherry Studio: it names the autostart entry too.
    const appUserModelId = hasOwnDataDirs() ? getActiveBrand().appId : getApplicationId()
    app.setAppUserModelId(`${appUserModelId}${app.isPackaged ? '' : '.Development'}`)
  }

  // Start lifecycle (BeforeReady runs parallel with app.whenReady)
  application.registerAll(serviceList)
  const bootstrapPromise = application.bootstrap()

  await app.whenReady()
  logger.info('preboot: app ready', { ms: sinceLaunch() })
  splashWindowService.show()
  // Wait for lifecycle bootstrap (all core services are now ready)
  await bootstrapPromise
  logger.info('bootstrap: lifecycle ready', { ms: sinceLaunch() })

  // Record current version for upgrade-path tracking
  versionService.recordCurrentVersion()

  // Legacy monolithic IPC registration — causes timing coupling between
  // bootstrap and IPC readiness. TODO(v2): decompose into per-service
  // ipcHandle/ipcOn inside lifecycle services.
  await registerIpc()
}

// Top-level safety net: bootstrap() handles known fatal errors internally
// (ServiceInitError → dialog → exit/relaunch), so this catch only fires
// for unexpected errors that escape the normal handling path.
startApp().catch((error) => {
  splashWindowService.close()
  logger.error('Fatal startup error:', error)
  application.forceExit(1)
})
