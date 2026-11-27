import { defineUtilityProcess } from '@main/core/utilityProcess/defineUtilityProcess'
import type { UtilityProcessMethod } from '@main/core/utilityProcess/types'

import type {
  OpenWebFetchRequestInput,
  OpenWebFetchResult,
  OpenWebSearchExecutionInput,
  OpenWebSearchExecutionResult
} from './openWebSearch/types'

export type OpenWebSearchProcessContract = {
  methods: {
    search: UtilityProcessMethod<OpenWebSearchExecutionInput, OpenWebSearchExecutionResult>
    fetchUrl: UtilityProcessMethod<OpenWebFetchRequestInput, OpenWebFetchResult>
  }
}

export const openWebSearchProcess = defineUtilityProcess<OpenWebSearchProcessContract>({
  id: 'websearch.openwebsearch',
  entry: 'open-web-search',
  cancellation: 'cooperative',
  idleTimeoutMs: 120_000
})
