import { defineProvider } from './types'

// The adapter's root carries no `/v1`.
export default defineProvider({
  id: 'justai',
  name: 'Just AI Caila',
  availableInEditions: ['global', 'cn'],
  defaultChatEndpoint: 'openai-chat-completions',
  endpointConfigs: {
    'openai-chat-completions': {
      adapterFamily: 'openai-compatible',
      baseUrl: 'https://caila.io/api/adapters/openai',
      reasoningFormat: { type: 'none' }
    }
  },
  metadata: {
    website: {
      apiKey: 'https://caila.io/',
      docs: 'https://docs.caila.io/hub/api/openai-api/',
      models: 'https://caila.io/catalog',
      official: 'https://just-ai.com/llm-api/'
    }
  }
})
