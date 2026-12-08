import { net } from 'electron'
import semver from 'semver'
import * as z from 'zod'

import { generateUserAgent } from '@main/utils/systemInfo'
import { stripReleaseNotesHeading } from '@shared/utils/releaseNotes'

const REPOSITORY = { owner: 'usunrise88', repo: 'era-agent' } as const
const REPOSITORY_URL = `https://github.com/${REPOSITORY.owner}/${REPOSITORY.repo}`
const RELEASES_API = `https://api.github.com/repos/${REPOSITORY.owner}/${REPOSITORY.repo}/releases?per_page=30`
// Installed builds up to 0.4.0 read this tag format; it must not change.
const TAG_PREFIX = 'era-v'
const REQUEST_TIMEOUT_MS = 10_000

export const ERA_UPDATE_FEED = { provider: 'github', ...REPOSITORY } as const
export const ERA_LATEST_RELEASE_URL = `${REPOSITORY_URL}/releases/latest`

export const eraDownloadUrl = (tag: string, fileName: string) =>
  `${REPOSITORY_URL}/releases/download/${tag}/${fileName}`

const githubReleasesSchema = z.array(
  z.object({
    tag_name: z.string(),
    html_url: z.string(),
    draft: z.boolean(),
    prerelease: z.boolean(),
    published_at: z.string().nullable(),
    body: z.string().nullish(),
    assets: z.array(z.object({ name: z.string(), size: z.number(), digest: z.string().nullish() }))
  })
)

export interface EraAsset {
  name: string
  url: string
  size: number
  /** From GitHub's asset digest; null when GitHub published none. */
  sha256: string | null
}

export interface EraRelease {
  version: string
  tag: string
  prerelease: boolean
  publishedAt: string
  notes: string
  pageUrl: string
  /** The attached `latest*.yml`; electron-updater cannot install on a platform without its own. */
  updateInfoFiles: string[]
  /** The Windows installer. */
  installer?: EraAsset
  portable?: EraAsset
  appImage?: EraAsset
  deb?: EraAsset
}

/** The "what changed" part of a release body written by `release-era.yml`. */
function extractNotes(body: string): string {
  const withoutTitle = body.replaceAll('\r\n', '\n').replace(/^\s*## Era Agent[^\n]*\n/, '')
  return stripReleaseNotesHeading(withoutTitle.split(/\n### (?:Возможности|Артефакты)/)[0])
}

/** Published Era releases, newest version first. */
export function parseEraReleases(payload: unknown): EraRelease[] {
  return githubReleasesSchema
    .parse(payload)
    .flatMap((release) => {
      const tag = release.tag_name
      const version = tag.slice(TAG_PREFIX.length)
      if (release.draft || !tag.startsWith(TAG_PREFIX) || semver.valid(version) !== version) return []

      const asset = (name: string): EraAsset | undefined => {
        const found = release.assets.find((candidate) => candidate.name === name)
        if (!found) return undefined
        const sha256 = /^sha256:([0-9a-f]{64})$/.exec(found.digest ?? '')?.[1] ?? null
        return { name, url: eraDownloadUrl(tag, name), size: found.size, sha256 }
      }

      return [
        {
          version,
          tag,
          prerelease: release.prerelease || semver.prerelease(version) !== null,
          publishedAt: release.published_at ?? '',
          notes: extractNotes(release.body ?? ''),
          pageUrl: release.html_url,
          updateInfoFiles: release.assets.map(({ name }) => name).filter((name) => /^latest.*\.yml$/.test(name)),
          installer: asset(`Era-Agent-${version}-win-x64-setup.exe`),
          portable: asset(`Era-Agent-${version}-win-x64-portable.exe`),
          appImage: asset(`Era-Agent-${version}-linux-x64.AppImage`),
          deb: asset(`Era-Agent-${version}-linux-x64.deb`)
        }
      ]
    })
    .sort((left, right) => semver.rcompare(left.version, right.version))
}

/** Anonymous read of the public API: no token and none of the app's identifiers. */
export async function listEraReleases(): Promise<EraRelease[]> {
  const response = await net.fetch(RELEASES_API, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': generateUserAgent(),
      'Cache-Control': 'no-cache'
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`GitHub releases answered ${response.status}`)
  return parseEraReleases(await response.json())
}
