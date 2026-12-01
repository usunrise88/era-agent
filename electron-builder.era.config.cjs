const fs = require('node:fs')
const path = require('node:path')
const { parse } = require('yaml')

module.exports = async function createEraEditionConfig() {
  const baseConfig = parse(fs.readFileSync(path.join(__dirname, 'electron-builder.yml'), 'utf-8'))
  const baseExtraResources = Array.isArray(baseConfig.extraResources) ? baseConfig.extraResources : []

  return {
    extends: './electron-builder.yml',
    appId: 'ru.era-platform.agent',
    productName: 'Era Agent',
    directories: {
      buildResources: 'build/brand/era'
    },
    protocols: [
      {
        name: 'Era Agent',
        schemes: ['era-agent']
      }
    ],
    extraMetadata: {
      cherryEdition: 'global',
      appBrand: 'era'
    },

    // The base hook plus an updater cache folder of Era's own.
    beforePack: 'scripts/packaging/era-before-pack.js',

    // Era ships its updates from GitHub releases, not Cherry's managed feed. The Cherry
    // build keeps the generic provider from electron-builder.yml.
    publish: [
      {
        provider: 'github',
        owner: 'usunrise88',
        repo: 'era-agent'
      }
    ],
    // latest.yml shows these in the app; without them the base config's Cherry Studio notes ship.
    releaseInfo: {
      releaseNotes: fs.readFileSync(path.join(__dirname, 'build/brand/era/release-notes.md'), 'utf-8')
    },
    extraResources: [
      ...baseExtraResources,
      {
        from: 'src/main/services/webSearch/openWebSearch/LICENSE',
        to: 'open-web-search/LICENSE'
      },
      {
        from: 'src/main/services/webSearch/openWebSearch/NOTICE.txt',
        to: 'open-web-search/NOTICE.txt'
      }
    ],
    win: {
      executableName: 'Era Agent',
      icon: 'build/brand/era/icon.ico',
      verifyUpdateCodeSignature: false
    },
    nsis: {
      guid: 'b9d7b11c-9e42-4b7f-a8c1-2f5a9e8c3d41',
      include: 'build/brand/era/nsis-installer.nsh',
      shortcutName: 'Era Agent',
      uninstallDisplayName: 'Era Agent'
    },
    linux: {
      executableName: 'era-agent',
      desktop: {
        entry: {
          Name: 'Era Agent',
          StartupWMClass: 'EraAgent'
        }
      },
      mimeTypes: ['x-scheme-handler/era-agent']
    }
  }
}
