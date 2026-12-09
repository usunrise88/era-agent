import axios from 'axios'

/** Searches that run without a pause in any minute; the next ones wait longer and longer, up to `maxDelayMs`. */
export interface SearchPacingConfig {
  freePerMinute: number
  /** 0 turns the pause off. */
  maxDelayMs: number
}

export const DEFAULT_SEARCH_PACING: SearchPacingConfig = { freePerMinute: 5, maxDelayMs: 8000 }

const WINDOW_MS = 60_000
/** Every search past the free ones in the window adds this much to the pause. */
const STEP_MS = 1000
const JITTER = 0.2
/** An engine that blocked us rests this long, then twice as long for each further block, up to the cap. */
const BLOCK_REST_MS = 60_000
const BLOCK_REST_MAX_MS = 30 * 60_000

/** An engine answered with a challenge page or refused the client; the request itself was fine. */
export class EngineBlockedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EngineBlockedError'
  }
}

export function isEngineBlocked(error: unknown): boolean {
  if (error instanceof EngineBlockedError) return true
  const status = axios.isAxiosError(error) ? error.response?.status : undefined
  return status === 429 || status === 403
}

export interface PacingClock {
  now(): number
  sleep(ms: number, signal?: AbortSignal): Promise<void>
  random(): number
}

const realClock: PacingClock = {
  now: () => Date.now(),
  random: () => Math.random(),
  sleep: (ms, signal) =>
    new Promise((resolve, reject) => {
      signal?.throwIfAborted()
      const onAbort = () => {
        clearTimeout(timer)
        reject(signal?.reason)
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
}

/**
 * Keeps searches one at a time, slows them as the last minute fills up, and rests an engine that blocked us.
 * A burst of searches costs the user a few seconds; it no longer costs the IP its standing with the engines.
 */
export function createSearchPacing(clock: PacingClock = realClock) {
  const starts: number[] = []
  const resting = new Map<string, { until: number; blocks: number }>()
  let tail: Promise<unknown> = Promise.resolve()

  function delayFor(config: SearchPacingConfig): number {
    const now = clock.now()
    while (starts.length > 0 && now - starts[0] >= WINDOW_MS) starts.shift()
    const over = starts.length - config.freePerMinute + 1
    if (over <= 0 || config.maxDelayMs <= 0) return 0
    const jitter = 1 + (clock.random() * 2 - 1) * JITTER
    return Math.min(config.maxDelayMs, Math.round(STEP_MS * over * jitter))
  }

  return {
    /** Runs `task` after the searches queued before it, once the pause for the recent volume has passed. */
    run<T>(config: SearchPacingConfig, signal: AbortSignal | undefined, task: (delayedMs: number) => Promise<T>) {
      const turn = tail.then(async () => {
        signal?.throwIfAborted()
        const delay = delayFor(config)
        if (delay > 0) await clock.sleep(delay, signal)
        starts.push(clock.now())
        return task(delay)
      })
      tail = turn.catch(() => undefined)
      return turn
    },
    /** Milliseconds left of an engine's rest, 0 when it may be used. */
    restLeft(engine: string): number {
      const rest = resting.get(engine)
      return rest ? Math.max(0, rest.until - clock.now()) : 0
    },
    blocked(engine: string): void {
      const blocks = (resting.get(engine)?.blocks ?? 0) + 1
      const rest = Math.min(BLOCK_REST_MAX_MS, BLOCK_REST_MS * 2 ** (blocks - 1))
      resting.set(engine, { until: clock.now() + rest, blocks })
    },
    worked(engine: string): void {
      resting.delete(engine)
    }
  }
}

export type SearchPacing = ReturnType<typeof createSearchPacing>
