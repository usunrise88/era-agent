const beforePack = require('./before-pack')

const ERA_UPDATER_CACHE_DIR = 'era-agent-updater'

/**
 * electron-builder derives the updater cache folder from the package name, which Era shares with
 * Cherry Studio, and offers no option for it. app-update.yml and the NSIS installer both read it here.
 */
function applyEraUpdaterCache(appInfo) {
  Object.defineProperty(appInfo, 'updaterCacheDirName', { configurable: true, value: ERA_UPDATER_CACHE_DIR })
}

exports.applyEraUpdaterCache = applyEraUpdaterCache
exports.default = async function (context) {
  applyEraUpdaterCache(context.packager.appInfo)
  await beforePack.default(context)
}
