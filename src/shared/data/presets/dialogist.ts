export const DIALOGIST_PROVIDER_ID = 'dialogist' as const
export const DIALOGIST_PROVIDER_NAME = 'Dialogist' as const
export const DIALOGIST_CLIENT_ID = 'era-agent' as const
export const DIALOGIST_DEFAULT_ISSUER_URL = 'https://id.dialogist.cc' as const
export const DIALOGIST_OAUTH_SCOPES = 'openid profile email offline_access' as const
export const DIALOGIST_DEFAULT_CONTEXT_WINDOW = 131_072
export const DIALOGIST_DEFAULT_MAX_OUTPUT_TOKENS = 32_768

export function isDialogistProviderId(providerId: string): boolean {
  return providerId === DIALOGIST_PROVIDER_ID
}
