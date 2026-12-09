import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useIpcOn } from '@renderer/ipc'
import { toast } from '@renderer/services/toast'
import { WEB_SEARCH_PROVIDER_PRESET_MAP } from '@shared/data/presets/webSearchProviders'

export function useWebSearchFallbackNotice(): void {
  const { t } = useTranslation()
  const notices = useRef(new Map<string, number>())

  useEffect(() => {
    const seen = notices.current
    return () => seen.clear()
  }, [])

  useIpcOn('web_search.fallback', ({ primaryProviderId, fallbackProviderId, capability }) => {
    const now = Date.now()
    const key = JSON.stringify([primaryProviderId, fallbackProviderId, capability])
    const previous = notices.current.get(key)
    if (previous !== undefined && now - previous < 10_000) return
    notices.current.set(key, now)
    toast.warning({
      description: t('message.websearch.provider_fallback', {
        provider: WEB_SEARCH_PROVIDER_PRESET_MAP[primaryProviderId]?.name ?? primaryProviderId,
        fallbackProvider: WEB_SEARCH_PROVIDER_PRESET_MAP[fallbackProviderId]?.name ?? fallbackProviderId
      }),
      timeout: 8000
    })
  })

  useIpcOn('web_search.slowed', ({ blocked }) => {
    const now = Date.now()
    const previous = notices.current.get('slowed')
    if (previous !== undefined && now - previous < 30_000) return
    notices.current.set('slowed', now)
    toast.warning({
      description: t(blocked ? 'message.websearch.slowed_blocked' : 'message.websearch.slowed'),
      timeout: 8000
    })
  })
}
