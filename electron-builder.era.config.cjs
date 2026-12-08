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
      appBrand: 'era',
      // Linux: the entry Electron registers era-agent:// links to, named after `linux.executableName`.
      desktopName: 'era-agent.desktop',
      homepage: 'https://github.com/usunrise88/era-agent'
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
      maintainer: 'Era Agent',
      vendor: 'Era Agent',
      desktop: {
        entry: {
          Name: 'Era Agent',
          StartupWMClass: 'EraAgent'
        }
      },
      mimeTypes: ['x-scheme-handler/era-agent']
    },
    // Otherwise the package is named after package.json and would replace Cherry Studio's.
    deb: {
      packageName: 'era-agent',
      // electron-builder's own list plus ALSA, without which Electron does not start.
      depends: [
        'libgtk-3-0',
        'libnotify4',
        'libnss3',
        'libxss1',
        'libxtst6',
        'xdg-utils',
        'libatspi2.0-0',
        'libuuid1',
        'libsecret-1-0',
        'libasound2t64 | libasound2'
      ]
    }
  }
}
