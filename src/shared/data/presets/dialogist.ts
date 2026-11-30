import { createUniqueModelId } from '@shared/data/types/model'

export const DIALOGIST_PROVIDER_ID = 'dialogist' as const
export const DIALOGIST_PROVIDER_NAME = 'Dialogist' as const
export const DIALOGIST_CLIENT_ID = 'era-agent' as const
export const DIALOGIST_DEFAULT_ISSUER_URL = 'https://id.dialogist.cc' as const
export const DIALOGIST_MCP_DEFAULT_URL = 'https://mcp.dialogist.cc/mcp' as const
export const DIALOGIST_OAUTH_SCOPES = 'openid profile email offline_access' as const
export const DIALOGIST_DEFAULT_CONTEXT_WINDOW = 131_072
export const DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS = 32_768

/** Session partition every Dialogist product webview shares; it holds nothing but their sign-in. */
export const DIALOGIST_WEB_PARTITION = 'persist:dialogist'

const DIALOGIST_MINI_APP_ID_PREFIX = 'dialogist-product-'

/** Mini app ids are limited to `[\w-]` by the shared-cache key template. */
export function dialogistMiniAppId(productId: string): string {
  return `${DIALOGIST_MINI_APP_ID_PREFIX}${productId.replace(/[^\w-]/g, '-')}`
}

export function isDialogistMiniAppId(appId: string): boolean {
  return appId.startsWith(DIALOGIST_MINI_APP_ID_PREFIX)
}

/** The product a link belongs to: same origin, and the closest path when products share one. */
export function findDialogistProductByUrl<T extends { url: string }>(
  products: readonly T[],
  link: string
): T | undefined {
  const target = URL.parse(link)
  if (!target) return undefined
  const sameOrigin = products.flatMap((product) => {
    const url = URL.parse(product.url)
    return url && url.origin === target.origin ? [{ product, path: url.pathname.replace(/\/+$/, '') }] : []
  })
  const underPath = sameOrigin
    .filter(({ path }) => target.pathname === path || target.pathname.startsWith(`${path}/`))
    .sort((a, b) => b.path.length - a.path.length)
  return (underPath[0] ?? sameOrigin[0])?.product
}

/**
 * Fallback id, used only when provisioning returns no usable
 * `ai_gateway.default_model`. The live default comes from that response.
 */
export const DIALOGIST_DEFAULT_MODEL_ID = 'qwen3.6' as const
export const DIALOGIST_DEFAULT_MODEL_NAME = 'Qwen 3.8 27B' as const
export const DIALOGIST_DEFAULT_MODEL_GROUP = 'Qwen' as const
export const DIALOGIST_DEFAULT_UNIQUE_MODEL_ID = createUniqueModelId(DIALOGIST_PROVIDER_ID, DIALOGIST_DEFAULT_MODEL_ID)

/**
 * Display names for gateway model ids that must not reach users: the gateway
 * reports an alias (`qwen3.6` serves Qwen 3.8 27B). Ids the map does not know
 * keep the id itself so a future gateway model still shows up in the list.
 */
const DIALOGIST_MODEL_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  'qwen3.6': DIALOGIST_DEFAULT_MODEL_NAME,
  // Legacy id still served by the gateway while the alias is being rolled out.
  'qwen-3.8-27b': DIALOGIST_DEFAULT_MODEL_NAME
}

export function resolveDialogistModelDisplayName(modelId: string): string {
  return DIALOGIST_MODEL_DISPLAY_NAMES[modelId] ?? modelId
}

/** Group label for a gateway model id; a known alias keeps its family, not the raw id. */
export function resolveDialogistModelGroup(modelId: string, fallback: string): string {
  return DIALOGIST_MODEL_DISPLAY_NAMES[modelId] ? DIALOGIST_DEFAULT_MODEL_GROUP : fallback
}

export function isDialogistProviderId(providerId: string): boolean {
  return providerId === DIALOGIST_PROVIDER_ID
}
