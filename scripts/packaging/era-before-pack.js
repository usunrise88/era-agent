const beforePack = require('./before-pack')

const ERA_UPDATER_CACHE_DIR = 'era-agent-updater'

/**
 * electron-builder derives the updater cache folder from the package name, which Era shares with
 * Cherry Studio, and offers no option for it. app-update.yml and the NSIS installer both read it here.
 */
function applyEraUpdaterCache(appInfo) {
  Object.defineProperty(appInfo, 'updaterCacheDirName', { configurable: true, value: ERA_UPDATER_CACHE_DIR })
}

const CHERRY_SCHEME = 'cherrystudio'

/** `extends` concatenates the base config's lists, so Cherry Studio's link scheme is dropped here. */
function dropCherryScheme(config) {
  config.protocols = [config.protocols ?? []].flat().filter((entry) => !entry.schemes.includes(CHERRY_SCHEME))
  if (config.linux?.mimeTypes) {
    config.linux.mimeTypes = config.linux.mimeTypes.filter((type) => type !== `x-scheme-handler/${CHERRY_SCHEME}`)
  }
}

exports.applyEraUpdaterCache = applyEraUpdaterCache
exports.dropCherryScheme = dropCherryScheme
exports.default = async function (context) {
  applyEraUpdaterCache(context.packager.appInfo)
  dropCherryScheme(context.packager.config)
  await beforePack.default(context)
}
