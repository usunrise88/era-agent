import { createHash } from 'node:crypto'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { net } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { appUpdateErrorCodes } from '@shared/ipc/errors/appUpdate'

import { downloadPortable } from '../portableDownload'

const CHUNKS = ['invented-portable-', 'payload-in-three-', 'pieces'].map((part) => Buffer.from(part))
const CONTENT = Buffer.concat(CHUNKS)
const NAME = 'Era-Agent-9.2.0-win-x64-portable.exe'

describe('downloadPortable', () => {
  let folder: string
  let running: string
  const asset = {
    name: NAME,
    url: `https://github.com/usunrise88/era-agent/releases/download/era-v9.2.0/${NAME}`,
    size: CONTENT.length,
    sha256: createHash('sha256').update(CONTENT).digest('hex')
  }

  const respond = (body: ReadableStream<Uint8Array>) =>
    vi
      .mocked(net.fetch)
      .mockResolvedValue(new Response(body, { headers: { 'content-length': String(CONTENT.length) } }))

  /** One chunk per pull, so the consumer decides how far the response has been read. */
  const chunked = (onPull?: (index: number) => void | Promise<void>) => {
    let index = 0
    return new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          await onPull?.(index)
          if (index === CHUNKS.length) return controller.close()
          controller.enqueue(CHUNKS[index++])
        }
      },
      { highWaterMark: 0 }
    )
  }

  const download = (overrides: Partial<typeof asset> = {}, controller = new AbortController()) =>
    downloadPortable({ ...asset, ...overrides }, { signal: controller.signal, onProgress: vi.fn() })

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'era-portable-'))
    running = path.join(folder, 'Era-Agent-9.1.0-win-x64-portable.exe')
    writeFileSync(running, 'running')
    vi.mocked(application.getPath).mockImplementation((key: string, filename?: string) =>
      key === 'app.portable_executable' ? running : path.join(folder, filename ?? '')
    )
  })

  afterEach(() => {
    chmodSync(folder, 0o700)
    rmSync(folder, { recursive: true, force: true })
    vi.mocked(net.fetch).mockReset()
  })

  it('saves the release next to the running file, reporting the bytes received', async () => {
    respond(chunked())
    const onProgress = vi.fn()

    const file = await downloadPortable(asset, { signal: new AbortController().signal, onProgress })

    expect(file).toBe(path.join(folder, NAME))
    expect(readFileSync(file)).toEqual(CONTENT)
    expect(onProgress).toHaveBeenLastCalledWith(CONTENT.length)
    expect(readdirSync(folder).sort()).toEqual([path.basename(running), NAME])
  })

  it('writes to disk while downloading and names the file only once it is verified', async () => {
    let onDiskBeforeTheEnd = { finalName: true, bytes: 0 }
    respond(
      chunked(async (index) => {
        if (index !== CHUNKS.length) return
        await vi.waitFor(() => {
          const temporary = readdirSync(folder).find((name) => name.startsWith(`${NAME}.tmp-`))!
          expect(statSync(path.join(folder, temporary)).size).toBeGreaterThan(0)
          onDiskBeforeTheEnd = {
            finalName: readdirSync(folder).includes(NAME),
            bytes: statSync(path.join(folder, temporary)).size
          }
        })
      })
    )

    await download()

    expect(onDiskBeforeTheEnd.finalName).toBe(false)
    expect(onDiskBeforeTheEnd.bytes).toBeGreaterThan(0)
  })

  it('deletes a file whose checksum does not match', async () => {
    respond(chunked())

    await expect(download({ sha256: 'f'.repeat(64) })).rejects.toMatchObject({
      code: appUpdateErrorCodes.CHECKSUM_MISMATCH
    })
    expect(readdirSync(folder)).toEqual([path.basename(running)])
  })

  it('leaves nothing behind when cancelled half way', async () => {
    const controller = new AbortController()
    respond(chunked((index) => (index === 2 ? controller.abort() : undefined)))

    await expect(download({}, controller)).rejects.toMatchObject({ code: appUpdateErrorCodes.CANCELLED })
    await vi.waitFor(() => expect(readdirSync(folder)).toEqual([path.basename(running)]))
  })

  // Root ignores directory permissions, and Windows has no equivalent of this mode.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'says so when the folder cannot be written to',
    async () => {
      respond(chunked())
      chmodSync(folder, 0o500)

      await expect(download()).rejects.toMatchObject({ code: appUpdateErrorCodes.NOT_WRITABLE })
    }
  )

  it('reuses a file that is already there and verified, and replaces one that is not', async () => {
    const target = path.join(folder, NAME)
    writeFileSync(target, CONTENT)
    await expect(download()).resolves.toBe(target)
    expect(net.fetch).not.toHaveBeenCalled()

    writeFileSync(target, Buffer.alloc(CONTENT.length, 'x'))
    respond(chunked())
    await download()
    expect(readFileSync(target)).toEqual(CONTENT)
  })

  it.each([
    ['without a published checksum', { sha256: null as unknown as string }],
    ['named like the running file, in any case', { name: 'ERA-AGENT-9.1.0-WIN-X64-PORTABLE.EXE' }]
  ])('refuses a release %s without requesting it', async (_label, overrides) => {
    await expect(download(overrides)).rejects.toMatchObject({ code: appUpdateErrorCodes.UNAVAILABLE })
    expect(net.fetch).not.toHaveBeenCalled()
    expect(readFileSync(running, 'utf8')).toBe('running')
  })
})
