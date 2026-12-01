import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PropsWithChildren } from 'react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PopupHost } from '@renderer/components/PopupHost'
import type { ComposerAttachment } from '@renderer/utils/message/composerAttachment'

// Progress lives in the cache: the real one, so that updates reach the component.
vi.unmock('@data/CacheService')
vi.unmock('@data/hooks/useCache')
// The card's "Add file" shows its dialog through the real popup host.
vi.mock('@renderer/services/popup', async (importOriginal) => await importOriginal())

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key)
  })
}))

import { addPickedFilesToKnowledgeBase, ChatKnowledgeUpload } from '../ChatKnowledgeUpload'
import { readUploadProgress, rejectAtlasFile } from '../knowledgeUpload'

const requestMock = vi.mocked(window.api.ipcApi.request)

const limits = {
  max_file_size_mb: 100,
  max_sources_per_domain: 1000,
  default_top_k: 8,
  default_ocr_mode: 'digital',
  supported_extensions: ['.md', '.pdf', '.zip']
}

const attachment = (name: string, size = 2048): ComposerAttachment =>
  ({
    fileTokenSourceId: name,
    path: `/work/${name}`,
    name,
    origin_name: name,
    ext: name.slice(name.lastIndexOf('.')),
    size,
    type: 'document'
  }) as ComposerAttachment

const source = (id: string, status: string, error_message: string | null = null) =>
  ({ id, status, error_message }) as never

let sessions = 0
let sourceAnswers: Array<ReturnType<typeof source>[]>
let upload: () => Promise<unknown>

function mockServer() {
  requestMock.mockImplementation(async (route: string) => {
    const ok = (data: unknown) => ({ ok: true as const, data })
    if (route === 'dialogist.auth.get_state') return ok({ phase: 'signed-in', activeOrgId: 'org-1' })
    if (route === 'atlas.status') return ok({ enabled: true, signedIn: true, limits })
    if (route === 'atlas.kb.list') return ok({ items: [{ id: 'kb-1', name: 'Регламенты' }], total: 1 })
    if (route === 'atlas.sources.upload_files') return ok(await upload())
    if (route === 'atlas.sources.list') {
      return ok({ items: sourceAnswers.length > 1 ? sourceAnswers.shift() : sourceAnswers[0] })
    }
    return ok(undefined)
  })
}

function show(files: ComposerAttachment[]) {
  const sessionId = `session-${++sessions}`
  const wrapper = ({ children }: PropsWithChildren) => (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
  )
  return render(<ChatKnowledgeUpload sessionId={sessionId} files={files} />, { wrapper })
}

async function addToBase() {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'atlas.chat_upload.add' }))
  const confirm = await screen.findByRole('button', { name: 'common.add' })
  await waitFor(() => expect(confirm).toBeEnabled())
  await user.click(confirm)
}

const uploadCalls = () => requestMock.mock.calls.filter(([route]) => route === 'atlas.sources.upload_files')

describe('ChatKnowledgeUpload', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(window.api.ipcApi.on).mockReturnValue(() => undefined)
    upload = async () => [{ source_id: 'src-1', job_id: 'job-1', task_id: 'task-1' }]
    sourceAnswers = [[source('src-1', 'ready')]]
    mockServer()
  })

  it('says what the base accepts up front and sends only the files it would take', async () => {
    show([attachment('график.pdf'), attachment('запись.mp4'), attachment('архив.pdf', 200 * 1024 * 1024)])

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'atlas.chat_upload.add' }))

    expect(screen.getByText('atlas.chat_upload.limits:{"formats":"MD, PDF, ZIP","maxMb":100}')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'запись.mp4' })).toBeDisabled()
    expect(screen.getByText('atlas.chat_upload.unsupported')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'архив.pdf' })).toBeDisabled()
    expect(screen.getByText('atlas.chat_upload.too_large:{"maxMb":100}')).toBeInTheDocument()

    const confirm = screen.getByRole('button', { name: 'common.add' })
    await waitFor(() => expect(confirm).toBeEnabled())
    await user.click(confirm)

    await screen.findByText('atlas.chat_upload.state.ready')
    expect(uploadCalls()).toEqual([['atlas.sources.upload_files', { kbId: 'kb-1', filePaths: ['/work/график.pdf'] }]])
  })

  it('adds files picked for one base to that base, with the same limits and no other base offered', async () => {
    const picked = ['график.pdf', 'запись.mp4'].map((name) => ({ ...attachment(name), id: name, created_at: '' }))
    window.api.file.select = vi.fn().mockResolvedValue(picked)
    render(<PopupHost />)

    const added = addPickedFilesToKnowledgeBase('session-card', { id: 'kb-9', name: 'Каталог' })

    expect(await screen.findByText('atlas.chat_upload.dialog_description_base:{"name":"Каталог"}')).toBeInTheDocument()
    expect(screen.queryByText('atlas.chat_upload.base_label')).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'запись.mp4' })).toBeDisabled()
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.add' }))
    await added

    expect(uploadCalls()).toEqual([['atlas.sources.upload_files', { kbId: 'kb-9', filePaths: ['/work/график.pdf'] }]])
  })

  it('follows indexing until it is ready', async () => {
    sourceAnswers = [[source('src-1', 'processing')], [source('src-1', 'ready')]]
    show([attachment('график.pdf')])

    await addToBase()

    expect(await screen.findByText('atlas.chat_upload.state.indexing')).toBeInTheDocument()
    expect(await screen.findByText('atlas.chat_upload.state.ready', {}, { timeout: 6000 })).toBeInTheDocument()
  }, 10_000)

  it("claims no reason Atlas did not give, and keeps Atlas's own text under details", async () => {
    sourceAnswers = [[source('src-1', 'error', 'В файле нет текста')]]
    show([attachment('скан.pdf')])

    await addToBase()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('atlas.error.indexing_failed')
    expect(alert).not.toHaveTextContent('В файле нет текста')
    await userEvent.setup().click(screen.getByRole('button', { name: 'common.detail' }))
    expect(alert).toHaveTextContent('В файле нет текста')
  })

  it('words a refusal Atlas is known for, whether the upload or the indexing hit it', async () => {
    upload = () => Promise.reject(new Error('Knowledge base is deactivated; reactivate it to ingest'))
    show([attachment('график.pdf')])

    await addToBase()

    expect(await screen.findByRole('alert')).toHaveTextContent('failure.atlas_kb_inactive.title')
  })
})

describe('Atlas upload rules', () => {
  it('refuses what the advertised limits rule out, and nothing without limits', () => {
    expect(rejectAtlasFile({ name: 'a.PDF', size: 10 }, limits)).toBeNull()
    expect(rejectAtlasFile({ name: 'Makefile', size: 10 }, limits)).toBe('unsupported')
    expect(rejectAtlasFile({ name: 'a.pdf', size: 101 * 1024 * 1024 }, limits)).toBe('too_large')
    expect(rejectAtlasFile({ name: 'a.mp4', size: 10 }, null)).toBeNull()
  })

  it('reports an archive only once all of its documents settled', () => {
    const ids = ['a', 'b']

    expect(readUploadProgress(ids, [source('a', 'error', 'bad'), source('b', 'pending')])).toEqual({
      state: 'indexing'
    })
    expect(readUploadProgress(ids, [source('a', 'ready'), source('b', 'error', 'bad')])).toEqual({
      state: 'error',
      error: 'bad'
    })
    expect(readUploadProgress(ids, [source('a', 'ready'), source('b', 'ready')])).toEqual({ state: 'ready' })
    // Deleted from the base before it settled.
    expect(readUploadProgress(ids, [source('a', 'ready')])).toEqual({ state: 'error' })
  })
})
