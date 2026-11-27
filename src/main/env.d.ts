import type { AppEdition } from '@shared/types/appEdition'
import type { BrandId } from '@shared/utils/brand'

declare global {
  const __APP_EDITION__: AppEdition
  const __APP_BRAND__: BrandId

  interface ImportMetaEnv {
    readonly MAIN_VITE_CHERRYAI_CLIENT_SECRET: string
    readonly MAIN_VITE_CHERRY_CLOUD_CLIENT_SECRET?: string
    readonly MAIN_VITE_CHERRY_CLOUD_API_ORIGIN?: string
    readonly MAIN_VITE_POSTHOG_KEY?: string
  }
}
