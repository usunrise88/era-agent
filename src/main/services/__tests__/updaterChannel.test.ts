import { describe, expect, it } from 'vitest'

import { allowPrereleaseForChannel } from '../updaterChannel'

describe('allowPrereleaseForChannel', () => {
  it('keeps a stable install off pre-releases', () => {
    expect(allowPrereleaseForChannel('latest')).toBe(false)
  })

  it('includes pre-releases on the rc and beta channels', () => {
    expect(allowPrereleaseForChannel('rc')).toBe(true)
    expect(allowPrereleaseForChannel('beta')).toBe(true)
  })
})
