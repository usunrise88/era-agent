// @vitest-environment jsdom
/**
 * Era collects a report into a file the user hands over: nothing is sent, and chat records go in
 * only when asked.
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@renderer/i18n/resolver'

import { ErrorReportButton } from '../ErrorReportButton'
import { ErrorReportDialog } from '../ErrorReportDialog'

const request = vi.hoisted(() => vi.fn())

vi.unmock('@cherrystudio/ui')
vi.mock('@renderer/ipc', () => ({ ipcApi: { request } }))

const REPORT_PATH = '/invented/downloads/Era-Agent-report-9.9.9-2026-01-02.zip'

let exportResult: () => unknown

const exports_ = () => request.mock.calls.filter(([route]) => route === 'diagnostics.bundle.export')
const chatsBox = () => screen.getByRole('checkbox')

describe('Era error report', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    vi.stubGlobal('__APP_BRAND__', 'era')
    exportResult = () => ({ status: 'saved', filePath: REPORT_PATH, archiveBytes: 2048, hasWarnings: false })
    request.mockReset().mockImplementation(async (route: string) => {
      if (route === 'app.get_info') return { version: '9.9.9', isPortable: true }
      if (route === 'diagnostics.bundle.inspect') {
        return {
          sources: {
            logs: { available: true, fileCount: 2, estimatedBytes: 4096 },
            chatRecords: { available: true, messageCount: 7, estimatedBytes: 100 }
          }
        }
      }
      if (route === 'diagnostics.bundle.export') return exportResult()
      return undefined
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('shows what the archive holds and collects it without chat records by default', async () => {
    const user = userEvent.setup()
    render(<ErrorReportDialog open onClose={vi.fn()} />)

    expect(await screen.findByText('Portable')).toBeInTheDocument()
    expect(await screen.findByText(/App logs, files: 2/)).toBeInTheDocument()
    expect(screen.getByText('Settings without keys, passwords and tokens')).toBeInTheDocument()
    expect(chatsBox()).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Collect report' }))

    expect(exports_()).toEqual([
      [
        'diagnostics.bundle.export',
        { includeLogs: true, includeTraces: false, includeChatRecords: false, includeSettings: true, range: '3d' }
      ]
    ])
    expect(await screen.findByText(/Give this file to whoever supports you/)).toBeInTheDocument()
    expect(screen.getByText((text) => text.startsWith(REPORT_PATH))).toBeInTheDocument()
    // Saving is the whole delivery: nothing is uploaded.
    expect(request.mock.calls.filter(([route]) => String(route).includes('upload'))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Show in folder' }))

    expect(request).toHaveBeenCalledWith('file.show_in_folder', { kind: 'path', path: REPORT_PATH })
  })

  it('warns before adding chat records and keeps to the conversation the error came from', async () => {
    const user = userEvent.setup()
    render(<ErrorReportDialog open onClose={vi.fn()} chatTopicId="invented-topic" initialDescription="It stalled" />)
    expect(screen.queryByText(/the text of your messages/)).not.toBeInTheDocument()

    await user.click(chatsBox())
    expect(screen.getByText(/the text of your messages/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Collect report' }))

    expect(exports_()[0][1]).toMatchObject({
      includeChatRecords: true,
      includeTraces: true,
      chatTopicId: 'invented-topic',
      description: 'It stalled'
    })
  })

  it('stays on the form when the user closes the save dialog, and explains a failure', async () => {
    const user = userEvent.setup()
    exportResult = () => ({ status: 'canceled' })
    render(<ErrorReportDialog open onClose={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Collect report' }))
    expect(screen.getByRole('button', { name: 'Collect report' })).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    exportResult = () => Promise.reject(new Error('disk full'))
    await user.click(screen.getByRole('button', { name: 'Collect report' }))

    expect(await screen.findByText('Could not save the report.')).toBeInTheDocument()
  })

  it('is one click away on a crash screen', async () => {
    const user = userEvent.setup()
    render(<ErrorReportButton />)

    await user.click(screen.getByRole('button', { name: 'Collect report' }))

    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Error report' })).toBeInTheDocument())
  })

  it('leaves crash screens alone where reports are uploaded instead', () => {
    vi.stubGlobal('__APP_BRAND__', 'cherry')

    const { container } = render(<ErrorReportButton />)

    expect(container).toBeEmptyDOMElement()
  })
})
