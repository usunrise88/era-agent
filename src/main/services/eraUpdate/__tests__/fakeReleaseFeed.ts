/**
 * An invented GitHub release feed for Era, in the shapes GitHub serves: the releases API, the Atom
 * feed, `releases/latest` and each release's update manifests. Versions and notes are made up.
 */
import { createHash } from 'node:crypto'

const REPOSITORY = 'https://github.com/usunrise88/era-agent'

export interface FakeRelease {
  version: string
  prerelease?: boolean
  draft?: boolean
  tag?: string
  notes?: string
  publishedAt?: string
  /** False while CI is still uploading, or for a release published without update metadata. */
  updateInfo?: boolean
  digest?: boolean
  installer?: Buffer
  portable?: Buffer
  /** Also publishes the Linux packages and `latest-linux.yml`. */
  linux?: boolean
}

export const fakeInstaller = (version: string) => Buffer.from(`invented installer ${version}`)
export const fakePortable = (version: string) => Buffer.from(`invented portable ${version}`)

const sha256 = (content: Buffer) => createHash('sha256').update(content).digest('hex')
const sha512 = (content: Buffer) => createHash('sha512').update(content).digest('base64')
const tagOf = (release: FakeRelease) => release.tag ?? `era-v${release.version}`

export const releaseBody = (version: string, notes: string) =>
  [
    `## Era Agent v${version} (Windows x64)`,
    '',
    `### Что изменилось в ${version}`,
    '',
    notes,
    '',
    '### Возможности / Highlights',
    '- invented highlight',
    '',
    '### Артефакты Windows x64',
    '- invented artifact'
  ].join('\r\n')

export function apiReleases(releases: FakeRelease[]) {
  return releases.map((release) => {
    const { version } = release
    const asset = (name: string, content: Buffer) => ({
      name,
      size: content.length,
      digest: release.digest === false ? null : `sha256:${sha256(content)}`
    })
    return {
      tag_name: tagOf(release),
      html_url: `${REPOSITORY}/releases/tag/${tagOf(release)}`,
      draft: release.draft ?? false,
      prerelease: release.prerelease ?? false,
      published_at: release.publishedAt ?? '2026-01-15T10:00:00Z',
      body: releaseBody(version, release.notes ?? `- Invented change in ${version}`),
      assets: [
        asset(`Era-Agent-${version}-win-x64-setup.exe`, release.installer ?? fakeInstaller(version)),
        asset(`Era-Agent-${version}-win-x64-portable.exe`, release.portable ?? fakePortable(version)),
        ...(release.updateInfo === false ? [] : [asset('latest.yml', Buffer.from('yml'))]),
        ...(release.linux
          ? [
              asset(`Era-Agent-${version}-linux-x64.AppImage`, Buffer.from('appimage')),
              asset(`Era-Agent-${version}-linux-x64.deb`, Buffer.from('deb')),
              asset('latest-linux.yml', Buffer.from('yml'))
            ]
          : [])
      ]
    }
  })
}

export function latestYml(release: FakeRelease, suffix = 'win-x64-setup.exe'): string {
  const content = release.installer ?? fakeInstaller(release.version)
  const name = `Era-Agent-${release.version}-${suffix}`
  return [
    `version: ${release.version}`,
    'files:',
    `  - url: ${name}`,
    `    sha512: ${sha512(content)}`,
    `    size: ${content.length}`,
    `path: ${name}`,
    `sha512: ${sha512(content)}`,
    'releaseNotes: |',
    `  ### Что изменилось в ${release.version}`,
    '',
    `  - Invented change in ${release.version}`,
    "releaseDate: '2026-01-15T10:00:00.000Z'",
    ''
  ].join('\n')
}

/** What github.com answers for `url`; `null` is a 404. `releases` are listed newest first. */
export function githubPage(url: string, releases: FakeRelease[]): string | null {
  const published = releases.filter((release) => !release.draft)
  const path = url.split('?')[0]
  if (path === `${REPOSITORY}/releases.atom`) {
    const entries = published.map(
      (release) =>
        `<entry><link rel="alternate" type="text/html" href="${REPOSITORY}/releases/tag/${tagOf(release)}"/>` +
        `<title>Era Agent v${release.version}</title><content type="html">invented</content></entry>`
    )
    return `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">${entries.join('')}</feed>`
  }
  if (path === `${REPOSITORY}/releases/latest`) {
    const latest = published.find((release) => !release.prerelease)
    return latest ? JSON.stringify({ tag_name: tagOf(latest) }) : null
  }
  for (const release of published) {
    const download = `${REPOSITORY}/releases/download/${tagOf(release)}`
    if (path === `${download}/latest.yml` && release.updateInfo !== false) return latestYml(release)
    if (path === `${download}/latest-linux.yml` && release.linux) return latestYml(release, 'linux-x64.AppImage')
  }
  return null
}
