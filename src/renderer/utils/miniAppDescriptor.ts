import { DIALOGIST_WEB_PARTITION, isDialogistMiniAppId } from '@shared/data/presets/dialogist'
import type { MiniApp, MiniAppKind, SiteMiniApp } from '@shared/data/types/miniApp'

export type MiniAppInput = Omit<SiteMiniApp, 'kind' | 'appId' | 'presetMiniAppId' | 'status' | 'orderKey'> & {
  appId: string
}

export function toTransientMiniApp(input: MiniAppInput): MiniApp {
  return {
    ...input,
    kind: 'site',
    appId: input.appId,
    presetMiniAppId: null,
    status: 'enabled',
    orderKey: ''
  }
}

/** The session a mini app's webview runs in; main gates each attachment by this name. */
export function miniAppPartition(appId: string, kind: MiniAppKind): string {
  if (kind === 'app') return `persist:miniapp:${appId}`
  return isDialogistMiniAppId(appId) ? DIALOGIST_WEB_PARTITION : 'persist:webview'
}
