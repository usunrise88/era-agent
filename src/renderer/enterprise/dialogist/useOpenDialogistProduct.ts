import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { cacheService } from '@data/CacheService'
import { loggerService } from '@logger'
import { useMiniAppPopup } from '@renderer/hooks/useMiniAppPopup'
import { ipcApi } from '@renderer/ipc'
import { webviewRuntimeService } from '@renderer/services/WebviewRuntimeService'
import { miniAppResourceKey } from '@renderer/utils/miniAppKeepAlive'
import { dialogistMiniAppId } from '@shared/data/presets/dialogist'
import type { DialogistProvisioning } from '@shared/ipc/schemas/dialogist'

const logger = loggerService.withContext('useOpenDialogistProduct')

type DialogistProduct = DialogistProvisioning['products'][number]

export function dialogistProductName(product: DialogistProduct, language: string): string {
  return product.name[language] ?? product.name.en ?? product.id
}

/**
 * Opens a product as a mini app tab. With `url` the tab goes to that address; without it an open
 * tab stays where it is and a new one starts at the product's own address.
 */
export function useOpenDialogistProduct(): (product: DialogistProduct, url?: string) => void {
  const { i18n } = useTranslation()
  const { openSmartMiniApp } = useMiniAppPopup()

  return useCallback(
    (product, url) => {
      const appId = dialogistMiniAppId(product.id)
      const guest = webviewRuntimeService.get(miniAppResourceKey(appId))?.element
      const current = cacheService.getShared(`mini_app.transient_descriptor.${appId}`)?.url

      openSmartMiniApp({
        appId,
        name: dialogistProductName(product, i18n.language),
        url: url ?? (guest ? current : undefined) ?? product.url
      })

      // A new address reaches an open tab through its descriptor; the same one has to be asked for.
      if (!guest || !url || url !== current) return
      try {
        void ipcApi
          .request('dialogist.product.open', { webviewId: guest.getWebContentsId(), url })
          .catch((error) => logger.error('Failed to open a Dialogist product', error as Error))
      } catch (error) {
        // Not ready yet: the guest still loads the address itself once it is.
        logger.debug('Dialogist product guest is not ready', { error })
      }
    },
    [i18n.language, openSmartMiniApp]
  )
}
