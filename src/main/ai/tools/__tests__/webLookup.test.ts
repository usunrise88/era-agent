import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@logger', () => ({
  loggerService: { withContext: () => ({ debug: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() }) }
}))

const { searchKeywordsMock, fetchUrlsMock } = vi.hoisted(() => ({
  searchKeywordsMock: vi.fn<() => Promise<{ results: Array<{ title: string; url: string; content: string }> }>>(),
  fetchUrlsMock: vi.fn()
}))
vi.mock('@application', () => ({
  application: {
    get: (name: string) => {
      if (name === 'WebSearchService') return { searchKeywords: searchKeywordsMock, fetchUrls: fetchUrlsMock }
      throw new Error(`Unexpected application.get(${name})`)
    }
  }
}))

import { WebPageNotFoundError, WebSearchSlowedError } from '@main/services/webSearch'

import { fetchWeb, searchWeb, webLookupModelOutput } from '../webLookup'

afterEach(() => vi.restoreAllMocks())

describe('searchWeb', () => {
  it('assigns disjoint id sets across calls', async () => {
    const results = [{ title: 'a', url: 'https://a.com', content: 'A' }]
    searchKeywordsMock.mockResolvedValue({ results })
    const first = (await searchWeb('q1')) as Array<{ id: string }>
    const second = (await searchWeb('q2')) as Array<{ id: string }>
    expect(first[0].id).not.toBe(second[0].id)
  })

  it('keeps the error shape on lookup failure', async () => {
    searchKeywordsMock.mockRejectedValueOnce(new Error('provider down'))
    expect(await searchWeb('query')).toEqual({ error: 'provider down', retryable: true })
  })

  it('tells the model the search is slowed by the engines, not to search again right away', async () => {
    searchKeywordsMock.mockRejectedValueOnce(new WebSearchSlowedError('All engines refused'))

    const output = await searchWeb('query')

    expect(output).toMatchObject({ retryable: false, slowed: true })
    expect(webLookupModelOutput(output)).toEqual({
      type: 'text',
      value: expect.stringMatching(/temporarily slowed.*Do not search again/)
    })
  })
})

describe('fetchWeb', () => {
  it('tells the model a page does not exist instead of asking it to retry', async () => {
    fetchUrlsMock.mockRejectedValueOnce(new WebPageNotFoundError('Page not found: the site returned HTTP 404'))

    const output = await fetchWeb(['https://example.com/gone'])

    expect(output).toMatchObject({ error: 'Page not found: the site returned HTTP 404', retryable: false })
    expect(webLookupModelOutput(output)).toEqual({
      type: 'text',
      value: expect.stringMatching(/does not exist.*Do not retry/)
    })
  })
})
