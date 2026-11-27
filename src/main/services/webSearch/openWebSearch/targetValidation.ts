/**
 * Derived from Aas-ee/open-webSearch `src/core/validation/targetValidation.ts` (Apache-2.0).
 */
import { isPublicHttpUrl } from './urlSafety'

export function validateGithubRepositoryUrl(url: string): boolean {
  try {
    const trimmedUrl = url.trim()
    if (trimmedUrl.startsWith('git@github.com:')) {
      return /^git@github\.com:[^/]+\/[^/]+/.test(trimmedUrl)
    }

    const urlObj = new URL(trimmedUrl)
    const isHttpsGithub =
      (urlObj.protocol === 'https:' || urlObj.protocol === 'http:') &&
      (urlObj.hostname === 'github.com' || urlObj.hostname === 'www.github.com')
    if (!isHttpsGithub) {
      return false
    }

    const pathParts = urlObj.pathname.split('/').filter((part) => part.length > 0)
    return pathParts.length === 2
  } catch {
    return false
  }
}

export function validatePublicWebUrl(url: string): boolean {
  return isPublicHttpUrl(url)
}
