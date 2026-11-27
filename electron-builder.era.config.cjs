module.exports = async function createEraEditionConfig() {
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
    win: {
      executableName: 'Era Agent'
    },
    linux: {
      executableName: 'era-agent'
    }
  }
}
