import { openAIEffortOnlyFormat } from './openAIEffortOnlyWire'
import { defineProvider } from './types'

// Models are `gpt://<folder>/<model>/<version>`; the app adds the folder the user entered.
export default defineProvider({
  id: 'yandex',
  name: 'Yandex AI Studio',
  availableInEditions: ['global', 'cn'],
  defaultChatEndpoint: 'openai-chat-completions',
  endpointConfigs: {
    'openai-chat-completions': {
      adapterFamily: 'openai-compatible',
      baseUrl: 'https://ai.api.cloud.yandex.net/v1',
      // `stream_options` is not documented for this host.
      dialect: { streamOptions: false },
      reasoningFormat: openAIEffortOnlyFormat
    }
  },
  metadata: {
    website: {
      apiKey: 'https://aistudio.yandex.ru/docs/ru/ai-studio/operations/get-api-key.html',
      docs: 'https://aistudio.yandex.ru/docs/ru/ai-studio/',
      models: 'https://aistudio.yandex.ru/docs/ru/ai-studio/concepts/generation/models.html',
      official: 'https://aistudio.yandex.ru/'
    }
  }
})
