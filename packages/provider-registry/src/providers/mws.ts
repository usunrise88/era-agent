import { openAIEffortOnlyFormat } from './openAIEffortOnlyWire'
import { defineProvider } from './types'

// `{project}` is replaced by the project the user entered; model ids are its deployment names.
export default defineProvider({
  id: 'mws',
  name: 'MWS GPT',
  availableInEditions: ['global', 'cn'],
  defaultChatEndpoint: 'openai-chat-completions',
  endpointConfigs: {
    'openai-chat-completions': {
      adapterFamily: 'openai-compatible',
      baseUrl: 'https://gpt.mwsapis.ru/projects/{project}/openai/v1',
      reasoningFormat: openAIEffortOnlyFormat
    }
  },
  metadata: {
    website: {
      apiKey: 'https://mws.ru/docs/cloud-platform/iam/general/keys-api-create.html',
      docs: 'https://mws.ru/docs/cloud-platform/gpt/general/whatis-gpt.html',
      models: 'https://mws.ru/docs/cloud-platform/gpt/general/gpt-models.html',
      official: 'https://mws.ru/cloud-platform/model-hub/'
    }
  }
})
