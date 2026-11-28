import type { FetchFunction } from '@ai-sdk/provider-utils'

import { application } from '@application'
import { customFetch } from '@main/ai/utils/customFetch'

export interface DialogistAuthHeaderContext {
  accessToken: string
  activeOrgId: string | null
}

export interface DialogistFetchAuthProvider {
  getAuthHeaderContext(options?: { forceRefresh?: boolean }): Promise<DialogistAuthHeaderContext | null>
}

export class DialogistAuthRequiredError extends Error {
  constructor(message = 'Not signed in to Dialogist ID. Sign in from your profile or provider settings.') {
    super(message)
    this.name = 'DialogistAuthRequiredError'
  }
}

function buildAuthenticatedHeaders(
  originalHeaders: HeadersInit | undefined,
  context: DialogistAuthHeaderContext
): Headers {
  const headers = new Headers(originalHeaders)
  headers.delete('x-api-key')
  headers.set('Authorization', `Bearer ${context.accessToken}`)
  if (context.activeOrgId) {
    headers.set('X-Dialogist-Org', context.activeOrgId)
  } else {
    headers.delete('X-Dialogist-Org')
  }
  return headers
}

const defaultAuthProvider: DialogistFetchAuthProvider = {
  async getAuthHeaderContext(options) {
    const authService = application.getOptional('DialogistAuthService')
    if (!authService) return null
    return authService.getAuthHeaderContext(options)
  }
}

/**
 * Fetch wrapper for the built-in `dialogist` AI provider.
 * Dynamically injects `Authorization: Bearer <jwt>` and `X-Dialogist-Org: <activeOrgId>`
 * on every request, and performs a single refresh + retry upon receiving HTTP 401.
 */
export function createDialogistFetch(
  innerFetch: FetchFunction = customFetch,
  authProvider: DialogistFetchAuthProvider = defaultAuthProvider
): FetchFunction {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const context = await authProvider.getAuthHeaderContext()
    if (!context?.accessToken) {
      throw new DialogistAuthRequiredError()
    }

    const firstHeaders = buildAuthenticatedHeaders(init?.headers, context)
    const response = await innerFetch(input, { ...init, headers: firstHeaders })
    if (response.status !== 401) {
      return response
    }

    const refreshed = await authProvider.getAuthHeaderContext({ forceRefresh: true })
    if (!refreshed?.accessToken) {
      return response
    }

    void response.body?.cancel?.().catch(() => undefined)
    const retryHeaders = buildAuthenticatedHeaders(init?.headers, refreshed)
    return innerFetch(input, { ...init, headers: retryHeaders })
  }
}
