import { useCallback, useEffect, useState } from 'react'

import { loggerService } from '@logger'
import { ipcApi } from '@renderer/ipc'
import type { OutputFor } from '@shared/ipc/types'

const logger = loggerService.withContext('useEraReleaseChoices')

export type EraReleaseChoices = OutputFor<'app.updater.releases.list'>

/** The published Era releases as this build can take them; `enabled` false skips the request. */
export function useEraReleaseChoices(enabled = true) {
  const [choices, setChoices] = useState<EraReleaseChoices>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let active = true
    setFailed(false)
    ipcApi
      .request('app.updater.releases.list')
      .then((result) => {
        if (active) setChoices(result)
      })
      .catch((error: unknown) => {
        logger.warn('Failed to load the release list', { error })
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [enabled, attempt])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  return { choices, failed, retry }
}
