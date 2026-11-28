import { createUniqueModelId } from '@shared/data/types/model'

export const DIALOGIST_PROVIDER_ID = 'dialogist' as const
export const DIALOGIST_PROVIDER_NAME = 'Dialogist' as const
export const DIALOGIST_CLIENT_ID = 'era-agent' as const
export const DIALOGIST_DEFAULT_ISSUER_URL = 'https://id.dialogist.cc' as const
export const DIALOGIST_MCP_DEFAULT_URL = 'https://mcp.dialogist.cc/mcp' as const
export const DIALOGIST_OAUTH_SCOPES = 'openid profile email offline_access' as const
export const DIALOGIST_DEFAULT_CONTEXT_WINDOW = 131_072
export const DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS = 32_768
export const DIALOGIST_DEFAULT_MODEL_ID = 'qwen-3.8-27b' as const
export const DIALOGIST_DEFAULT_MODEL_NAME = 'Qwen 3.8 27B' as const
export const DIALOGIST_DEFAULT_MODEL_GROUP = 'Qwen' as const
export const DIALOGIST_DEFAULT_UNIQUE_MODEL_ID = createUniqueModelId(DIALOGIST_PROVIDER_ID, DIALOGIST_DEFAULT_MODEL_ID)

export function isDialogistProviderId(providerId: string): boolean {
  return providerId === DIALOGIST_PROVIDER_ID
}
