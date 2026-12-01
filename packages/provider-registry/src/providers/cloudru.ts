import { defineProvider } from './types'

export default defineProvider({
  id: 'cloudru',
  name: 'Cloud.ru Foundation Models',
  availableInEditions: ['global', 'cn'],
  defaultChatEndpoint: 'openai-chat-completions',
  endpointConfigs: {
    'openai-chat-completions': {
      adapterFamily: 'openai-compatible',
      baseUrl: 'https://foundation-models.api.cloud.ru/v1',
      reasoningFormat: { type: 'none' }
    }
  },
  metadata: {
    website: {
      apiKey: 'https://cloud.ru/docs/foundation-models/ug/topics/api-ref__authentication?source-platform=Evolution',
      docs: 'https://cloud.ru/docs/foundation-models/ug/index?source-platform=Evolution',
      models: 'https://cloud.ru/docs/foundation-models/ug/topics/overview__available__models?source-platform=Evolution',
      official: 'https://cloud.ru/'
    }
  }
})
