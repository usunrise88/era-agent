/**
 * Derived from Aas-ee/open-webSearch `src/engines/github/github.ts` (Apache-2.0).
 */
import axios from 'axios'

import { buildAxiosRequestOptions } from '../httpRequest'
import type { OpenWebSearchRequestContext } from '../types'

const README_CANDIDATES = [
  'README.md',
  'README.mdx',
  'README.markdown',
  'README',
  'README.txt',
  'readme.md',
  'readme.mdx',
  'readme.markdown',
  'readme',
  'readme.txt'
]

function extractOwnerAndRepo(url: string): { owner: string; repo: string } | null {
  try {
    const trimmedUrl = url.trim()
    const patterns = [
      /(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)/i,
      /git@github\.com:([^/\s]+)\/([^/\s]+)\.git/i
    ]

    for (const pattern of patterns) {
      const match = trimmedUrl.match(pattern)
      if (match) {
        const [, owner, rawRepo] = match
        const repo = rawRepo.replace(/(?:[?#].*$|\.git$|\/.*$)/g, '')
        if (owner && repo) {
          return { owner: owner.trim(), repo: repo.trim() }
        }
      }
    }

    return null
  } catch {
    return null
  }
}

export async function fetchGithubReadme(
  githubUrl: string,
  context: OpenWebSearchRequestContext = {}
): Promise<string | null> {
  const repoInfo = extractOwnerAndRepo(githubUrl)
  if (!repoInfo) {
    return null
  }

  for (const readmeFile of README_CANDIDATES) {
    context.signal?.throwIfAborted()
    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/HEAD/${readmeFile}`

    try {
      const response = await axios.get<string>(
        rawUrl,
        buildAxiosRequestOptions({
          headers: { 'User-Agent': 'EraAgent-OpenWebSearch/1.0' },
          trustedStaticHost: true,
          proxyUrl: context.proxyUrl,
          signal: context.signal,
          fakeIpCidrs: context.fakeIpCidrs,
          timeout: context.timeoutMs ?? 10_000,
          responseType: 'text',
          validateStatus: (status) => status === 200 || status === 404
        })
      )

      if (response.status === 404) {
        continue
      }

      if (typeof response.data === 'string' && response.data.trim()) {
        return response.data
      }
    } catch (error) {
      if (context.signal?.aborted) {
        throw error
      }
      return null
    }
  }

  return null
}
