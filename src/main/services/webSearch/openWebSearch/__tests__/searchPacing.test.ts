import { AxiosError } from 'axios'
import { describe, expect, it, vi } from 'vitest'

import { createSearchPacing, EngineBlockedError, type PacingClock } from '../searchPacing'
import { createOpenWebSearchService, type SearchEngineExecutor } from '../searchService'
import { OPEN_WEBSEARCH_BLOCKED_CODE, type OpenWebSearchItem } from '../types'

/** A clock whose sleeps only move time forward, so a minute of pacing runs instantly. */
function fakeClock() {
  let now = 1_000_000
  const sleeps: number[] = []
  const clock: PacingClock = {
    now: () => now,
    random: () => 0.5,
    sleep: async (ms) => {
      sleeps.push(ms)
      now += ms
    }
  }
  return { clock, sleeps, advance: (ms: number) => (now += ms) }
}

const item = (engine: string, n = 1): OpenWebSearchItem => ({
  title: `Result ${n}`,
  url: `https://example.com/${engine}/${n}`,
  description: 'about it',
  source: 'example.com',
  engine
})
const works: SearchEngineExecutor = async () => [item('bing')]
const search = (
  service: ReturnType<typeof createOpenWebSearchService>,
  query = 'q',
  engines = ['bing', 'duckduckgo']
) => service.execute({ query, engines, limit: 5, pacing: { freePerMinute: 5, maxDelayMs: 8000 } })

describe('search pacing', () => {
  it('does not slow searches that come at an ordinary pace', async () => {
    const { clock, sleeps, advance } = fakeClock()
    const service = createOpenWebSearchService({ bing: works }, createSearchPacing(clock))

    for (let i = 0; i < 12; i += 1) {
      await search(service, `question ${i}`, ['bing'])
      advance(15_000)
    }

    expect(sleeps).toEqual([])
  })

  it('pauses a burst a little longer for every search past the free ones, and never beyond the ceiling', async () => {
    const { clock, sleeps } = fakeClock()
    const service = createOpenWebSearchService({ bing: works }, createSearchPacing(clock))

    const delays: number[] = []
    for (let i = 0; i < 16; i += 1) delays.push((await search(service, `question ${i}`, ['bing'])).delayedMs)

    expect(delays.slice(0, 5)).toEqual([0, 0, 0, 0, 0])
    expect(delays.slice(5, 9)).toEqual([1000, 2000, 3000, 4000])
    expect(Math.max(...delays)).toBe(8000)
    expect(sleeps).toEqual(delays.filter((delay) => delay > 0))
  })

  it('stops pausing once the busy minute is over', async () => {
    const { clock, advance } = fakeClock()
    const service = createOpenWebSearchService({ bing: works }, createSearchPacing(clock))
    for (let i = 0; i < 8; i += 1) await search(service, `question ${i}`, ['bing'])

    advance(61_000)

    expect((await search(service, 'one more', ['bing'])).delayedMs).toBe(0)
  })

  it('never pauses when the ceiling is 0', async () => {
    const { clock, sleeps } = fakeClock()
    const service = createOpenWebSearchService({ bing: works }, createSearchPacing(clock))

    for (let i = 0; i < 10; i += 1) {
      await service.execute({
        query: `question ${i}`,
        engines: ['bing'],
        limit: 5,
        pacing: { freePerMinute: 5, maxDelayMs: 0 }
      })
    }

    expect(sleeps).toEqual([])
  })

  it('runs searches asked at the same moment one after another, in the order asked', async () => {
    const { clock } = fakeClock()
    let running = 0
    let mostAtOnce = 0
    const order: string[] = []
    const slow: SearchEngineExecutor = async (query) => {
      running += 1
      mostAtOnce = Math.max(mostAtOnce, running)
      order.push(query)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running -= 1
      return [item('bing', order.length)]
    }
    const service = createOpenWebSearchService({ bing: slow }, createSearchPacing(clock))

    await Promise.all(['a', 'b', 'c', 'd'].map((query) => search(service, query, ['bing'])))

    expect(mostAtOnce).toBe(1)
    expect(order).toEqual(['a', 'b', 'c', 'd'])
  })

  it('lets a cancelled search out of the queue without running it', async () => {
    const { clock } = fakeClock()
    const bing = vi.fn(works)
    const service = createOpenWebSearchService({ bing }, createSearchPacing(clock))
    const controller = new AbortController()
    controller.abort(new Error('stopped'))

    await expect(
      service.execute({ query: 'q', engines: ['bing'], limit: 5 }, { signal: controller.signal })
    ).rejects.toThrow('stopped')
    expect(bing).not.toHaveBeenCalled()
  })
})

describe('engine rest after a block', () => {
  const blocked: SearchEngineExecutor = async () => {
    throw new EngineBlockedError('challenge page')
  }

  it('rests an engine that blocked us, searches with the next one, and tries it again once its rest is over', async () => {
    const { clock, advance } = fakeClock()
    const duckduckgo = vi.fn(blocked)
    const bing = vi.fn(works)
    const service = createOpenWebSearchService({ duckduckgo, bing }, createSearchPacing(clock))
    const run = () => search(service, 'q', ['duckduckgo', 'bing'])

    const first = await run()
    expect(first.partialFailures.map((failure) => [failure.engine, failure.code])).toEqual([['duckduckgo', 'blocked']])
    expect(first.results).toHaveLength(1)

    const second = await run()
    expect(second.partialFailures.map((failure) => [failure.engine, failure.code])).toEqual([['duckduckgo', 'resting']])
    expect(duckduckgo).toHaveBeenCalledTimes(1)

    advance(61_000)
    await run()
    expect(duckduckgo).toHaveBeenCalledTimes(2)
  })

  it('doubles the rest for every block in a row and forgets the blocks once the engine works again', async () => {
    const { clock, advance } = fakeClock()
    let answer: SearchEngineExecutor = blocked
    const duckduckgo = vi.fn<SearchEngineExecutor>((...args) => answer(...args))
    const service = createOpenWebSearchService({ duckduckgo, bing: works }, createSearchPacing(clock))
    const run = () => search(service, 'q', ['duckduckgo', 'bing'])

    await run()
    advance(61_000)
    await run()
    advance(61_000)
    await run()
    expect(duckduckgo).toHaveBeenCalledTimes(2)

    advance(61_000)
    answer = async () => [item('duckduckgo')]
    await run()
    expect(duckduckgo).toHaveBeenCalledTimes(3)

    answer = blocked
    await run()
    advance(61_000)
    await run()
    expect(duckduckgo).toHaveBeenCalledTimes(5)
  })

  it('treats HTTP 429 as a block but an ordinary failure or an empty answer as no reason to rest', async () => {
    const { clock } = fakeClock()
    const tooMany: SearchEngineExecutor = async () => {
      throw new AxiosError('too many', 'ERR_BAD_REQUEST', undefined, undefined, { status: 429 } as never)
    }
    const timeout: SearchEngineExecutor = async () => {
      throw new Error('socket hang up')
    }
    const empty: SearchEngineExecutor = vi.fn(async () => [])
    const service = createOpenWebSearchService(
      { bing: tooMany, duckduckgo: timeout, startpage: empty },
      createSearchPacing(clock)
    )

    const result = await search(service, 'q', ['bing', 'duckduckgo', 'startpage']).catch((error) => error)
    await search(service, 'q', ['bing', 'duckduckgo', 'startpage']).catch(() => undefined)

    expect((result as Error).message).toContain('bing: too many; duckduckgo: socket hang up')
    expect(empty).toHaveBeenCalledTimes(2)
  })

  it('reports a search every engine refused as blocked, not as a plain failure', async () => {
    const { clock } = fakeClock()
    const service = createOpenWebSearchService({ bing: blocked, duckduckgo: blocked }, createSearchPacing(clock))

    await expect(search(service)).rejects.toMatchObject({ code: OPEN_WEBSEARCH_BLOCKED_CODE })
    await expect(search(service)).rejects.toMatchObject({ code: OPEN_WEBSEARCH_BLOCKED_CODE })
  })

  it('leaves the blocked code off a failure that is only an empty answer', async () => {
    const { clock } = fakeClock()
    const service = createOpenWebSearchService({ bing: async () => [] }, createSearchPacing(clock))

    const error = await search(service, 'q', ['bing']).catch((caught) => caught)

    expect(error.message).toContain('returned no usable results')
    expect(error.code).toBeUndefined()
  })
})
