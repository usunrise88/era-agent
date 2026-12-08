import { describe, expect, it, vi } from 'vitest'

import { parseEraReleases } from '../releases'
import { apiReleases } from './fakeReleaseFeed'

vi.mock('@main/utils/systemInfo', () => ({ generateUserAgent: () => 'test-user-agent' }))

describe('parseEraReleases', () => {
  it('orders by version rather than by the order GitHub lists, and keeps Era tags only', () => {
    const releases = parseEraReleases(
      apiReleases([
        { version: '9.9.0' },
        { version: '9.10.0-rc.1' },
        { version: '9.10.0' },
        { version: '9.8.0', draft: true },
        { version: '9.7.0', tag: 'v9.7.0' },
        { version: '9.6.0', tag: 'era-vnext' }
      ])
    )

    expect(releases.map(({ version, prerelease }) => [version, prerelease])).toEqual([
      ['9.10.0', false],
      ['9.10.0-rc.1', true],
      ['9.9.0', false]
    ])
  })

  it('keeps only what changed from the release text', () => {
    const [release] = parseEraReleases(apiReleases([{ version: '9.1.0', notes: '- Invented first\r\n- second' }]))

    expect(release.notes).toBe('- Invented first\n- second')
  })

  it('reads the checksum GitHub publishes and leaves it out when there is none', () => {
    const [withDigest, withoutDigest] = parseEraReleases(
      apiReleases([{ version: '9.2.0' }, { version: '9.1.0', digest: false }])
    )

    expect(withDigest.portable).toMatchObject({
      name: 'Era-Agent-9.2.0-win-x64-portable.exe',
      url: 'https://github.com/usunrise88/era-agent/releases/download/era-v9.2.0/Era-Agent-9.2.0-win-x64-portable.exe',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/)
    })
    expect(withoutDigest.portable?.sha256).toBeNull()
  })

  it('takes no file whose name does not belong to that version', () => {
    const [payload] = apiReleases([{ version: '9.1.0' }])
    payload.assets = [{ name: '..\\Era-Agent-9.1.0-win-x64-portable.exe', size: 1, digest: null }]

    const [release] = parseEraReleases([payload])

    expect(release.portable).toBeUndefined()
    expect(release.installer).toBeUndefined()
    expect(release.updateInfoFiles).toEqual([])
  })

  it('rejects an answer that is not a release list', () => {
    expect(() => parseEraReleases({ message: 'API rate limit exceeded' })).toThrow()
  })
})
