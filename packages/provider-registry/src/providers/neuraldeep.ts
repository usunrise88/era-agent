import { openAIEffortOnlyFormat } from './openAIEffortOnlyWire'
import { defineProvider } from './types'

export default defineProvider({
  id: 'neuraldeep',
  name: 'NeuralDeep',
  availableInEditions: ['global', 'cn'],
  defaultChatEndpoint: 'openai-chat-completions',
  endpointConfigs: {
    'openai-chat-completions': {
      adapterFamily: 'openai-compatible',
      baseUrl: 'https://api.neuraldeep.ru/v1',
      reasoningFormat: openAIEffortOnlyFormat
    }
  },
  metadata: {
    website: {
      apiKey: 'https://hub.neuraldeep.ru/app/keys',
      docs: 'https://neuraldeep.ru/docs',
      models: 'https://hub.neuraldeep.ru/models',
      official: 'https://neuraldeep.ru/'
    }
  }
})
