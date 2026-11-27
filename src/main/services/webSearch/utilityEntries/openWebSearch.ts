import { serveUtilityProcess } from '@main/core/utilityProcess/runtime/serveUtilityProcess'

import type { OpenWebSearchProcessContract } from '../openWebSearchProcess'
import { openWebSearchHandlers } from './openWebSearchHandlers'

serveUtilityProcess<OpenWebSearchProcessContract>({
  id: 'websearch.openwebsearch',
  handlers: openWebSearchHandlers
})
