import type { UtilityProcessHandlers } from '@main/core/utilityProcess/runtime/serveUtilityProcess'

import { defaultOpenWebFetchService } from '../openWebSearch/fetchServices'
import { defaultOpenWebSearchService } from '../openWebSearch/searchService'
import type { OpenWebSearchProcessContract } from '../openWebSearchProcess'

export const openWebSearchHandlers: UtilityProcessHandlers<OpenWebSearchProcessContract> = {
  search: async (input, { signal }) => {
    return defaultOpenWebSearchService.execute(input, { signal })
  },
  fetchUrl: async (input, { signal }) => {
    return defaultOpenWebFetchService.execute(input, { signal })
  }
}
