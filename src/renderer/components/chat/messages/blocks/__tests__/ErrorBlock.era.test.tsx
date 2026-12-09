import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@renderer/i18n/resolver'
import type { SerializedError } from '@renderer/types/error'

import type { MessageListActions, MessageListItem } from '../../types'

const mocks = vi.hoisted(() => ({
  actions: {} as MessageListActions,
  request: vi.fn(),
  openSettingsTab: vi.fn(),
  showReport: vi.fn()
}))

vi.mock('@renderer/ipc', () => ({ ipcApi: { request: mocks.request } }))
vi.mock('@renderer/services/mainWindowNavigation', () => ({ openSettingsTab: mocks.openSettingsTab }))
vi.mock('@renderer/components/doctor', () => ({ DoctorPopup: { show: mocks.showReport } }))
vi.mock('../../MessageListProvider', () => ({ useMessageListActions: () => mocks.actions }))

import ErrorBlock from '../ErrorBlock'

const reply = (provider: string): MessageListItem => ({
  id: 'reply-1',
  role: 'assistant',
  topicId: 'topic-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  status: 'error',
  model: { id: 'demo-model', name: 'Demo', provider }
})

const failure = (fields: Record<string, string | number>): SerializedError => ({
  name: 'AI_APICallError',
  message: 'request failed',
  stack: null,
  ...fields
})

const show = (error: SerializedError, provider = 'dialogist') =>
  render(<ErrorBlock partId="part-1" error={error} message={reply(provider)} />)

describe('ErrorBlock in Era', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.actions = {}
    mocks.request.mockResolvedValue({ outcome: 'signed-in' })
  })

  it('offers to sign in again when the gateway no longer accepts the session', async () => {
    const user = userEvent.setup()
    show(failure({ message: 'Invalid token', statusCode: 401 }))

    expect(screen.getByRole('alert')).toHaveTextContent('Sign in to Dialogist')
    expect(screen.queryByText('Invalid token')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Detail' }))
    expect(screen.getByText('Invalid token')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sign in again' }))
    expect(mocks.request).toHaveBeenCalledWith('dialogist.auth.login', undefined)
  })

  describe('on the sign-in card', () => {
    const signedOut = () => failure({ message: 'Invalid token', statusCode: 401 })
    const answer = (
      phase: 'signed-in' | 'signed-out',
      login: { outcome: string; error?: string } = { outcome: 'signed-in' }
    ) =>
      mocks.request.mockImplementation(async (route: string) =>
        route === 'dialogist.auth.get_state' ? { phase } : login
      )

    it('repeats the question of a session that is still signed in', async () => {
      const user = userEvent.setup()
      const repeatQuestion = vi.fn()
      mocks.actions = { repeatQuestion }
      answer('signed-in')
      show(signedOut())

      await user.click(screen.getByRole('button', { name: 'Retry' }))

      await waitFor(() => expect(repeatQuestion).toHaveBeenCalledWith(expect.objectContaining({ id: 'reply-1' })))
      expect(mocks.request).not.toHaveBeenCalledWith('dialogist.auth.login', undefined)
    })

    it('signs in first when signed out, and repeats the question once that has worked', async () => {
      const user = userEvent.setup()
      const repeatQuestion = vi.fn()
      mocks.actions = { repeatQuestion }
      answer('signed-out')
      show(signedOut())

      await user.click(screen.getByRole('button', { name: 'Retry' }))

      await waitFor(() => expect(repeatQuestion).toHaveBeenCalledTimes(1))
      expect(mocks.request).toHaveBeenCalledWith('dialogist.auth.login', undefined)
      expect(mocks.request.mock.invocationCallOrder.at(-1)).toBeLessThan(repeatQuestion.mock.invocationCallOrder[0])
    })

    it.each([{ outcome: 'cancelled' }, { outcome: 'failed', error: 'Sign-in did not complete' }])(
      'repeats nothing when the sign-in ends as $outcome',
      async (login) => {
        const user = userEvent.setup()
        const repeatQuestion = vi.fn()
        mocks.actions = { repeatQuestion }
        answer('signed-out', login)
        show(signedOut())

        await user.click(screen.getByRole('button', { name: 'Retry' }))

        await waitFor(() => expect(mocks.request).toHaveBeenCalledWith('dialogist.auth.login', undefined))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled())
        expect(repeatQuestion).not.toHaveBeenCalled()
      }
    )

    it('offers no retry where the caller cannot repeat anything', () => {
      show(signedOut())

      expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    })
  })

  it('repeats the question that a failed reply answered', async () => {
    const user = userEvent.setup()
    const repeatQuestion = vi.fn()
    mocks.actions = { repeatQuestion }
    show(failure({ message: 'Service Unavailable', statusCode: 503 }))

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(repeatQuestion).toHaveBeenCalledWith(expect.objectContaining({ id: 'reply-1' }))
  })

  it('sends a certificate failure to the proxy settings', async () => {
    const user = userEvent.setup()
    show(failure({ message: 'net::ERR_CERT_AUTHORITY_INVALID' }))

    expect(screen.getByRole('alert')).toHaveTextContent("The server's certificate was not accepted")
    await user.click(screen.getByRole('button', { name: 'Go to Settings' }))

    expect(mocks.openSettingsTab).toHaveBeenCalledWith('/settings/general')
  })

  it('claims no cause for an error it does not know, and takes the text to the report', async () => {
    const user = userEvent.setup()
    show(failure({ message: 'flux capacitor drifted' }))

    expect(screen.getByRole('alert')).toHaveTextContent('An error occurred')
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Collect report' }))

    await waitFor(() =>
      expect(mocks.showReport).toHaveBeenCalledWith(
        expect.objectContaining({
          initialPanel: 'report',
          chatTopicId: 'topic-1',
          initialDescription: expect.stringContaining('flux capacitor drifted')
        })
      )
    )
  })

  it('does not guess a network cause for an unknown error of a stream', () => {
    show(failure({ message: 'flux capacitor drifted', streamStage: 'response-stream' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    expect(screen.getByRole('alert')).not.toHaveTextContent('interrupted')
  })

  it("keeps another provider's own remedy for its refused key", () => {
    show(failure({ message: 'Incorrect API key', statusCode: 401 }), 'openai')

    expect(screen.getByRole('alert')).toHaveTextContent('API Key is invalid')
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeInTheDocument()
  })

  it('opens every field of the error from under the original text', async () => {
    const user = userEvent.setup()
    const openErrorDetail = vi.fn()
    mocks.actions = { openErrorDetail }
    show(failure({ message: 'Gateway Timeout', statusCode: 504 }))

    await user.click(screen.getByRole('button', { name: 'Detail' }))
    await user.click(screen.getByRole('button', { name: 'All error fields' }))

    expect(openErrorDetail).toHaveBeenCalledWith(expect.objectContaining({ partId: 'part-1' }))
  })
})
