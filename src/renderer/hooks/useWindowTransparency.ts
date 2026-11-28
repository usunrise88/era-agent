import { useEffect } from 'react'

import { loggerService } from '@logger'
import { ipcApi } from '@renderer/ipc'

const logger = loggerService.withContext('useWindowTransparency')

/**
 * Reflect the main window's effective transparency on `<html>` so the era Aero
 * theme can switch between a translucent canvas (native material shows through)
 * and an honest opaque one. The value is resolved in the main process from the
 * `app.window.transparency` preference *and* platform capability (Windows 11
 * 22H2+ mica), so `auto` never advertises a translucency the window can't render.
 *
 * Main-window only: sub-windows never set `data-window-transparency` and keep the
 * opaque default the theme ships with.
 */
export function useWindowTransparency(): void {
  useEffect(() => {
    let active = true
    void ipcApi
      .request('app.get_info')
      .then((info) => {
        if (active) {
          document.documentElement.setAttribute('data-window-transparency', info.windowTransparency)
        }
      })
      .catch((error) => logger.error('Failed to resolve window transparency', error as Error))

    return () => {
      active = false
    }
  }, [])
}
