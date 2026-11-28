import { describe, expect, it, vi } from 'vitest'

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

import { createDialogistFetch, DialogistAuthRequiredError } from '../dialogistFetch'

describe('createDialogistFetch', () => {
  it('throws DialogistAuthRequiredError when user is signed out', async () => {
    const innerFetch = vi.fn()
    const fetchFn = createDialogistFetch(innerFetch, {
      getAuthHeaderContext: vi.fn().mockResolvedValue(null)
    })

    await expect(fetchFn('https://gateway.example.com/v1/chat/completions')).rejects.toThrow(DialogistAuthRequiredError)
    expect(innerFetch).not.toHaveBeenCalled()
  })

  it('injects dynamic Bearer JWT and X-Dialogist-Org while stripping x-api-key', async () => {
    const innerFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const fetchFn = createDialogistFetch(innerFetch, {
      getAuthHeaderContext: vi.fn().mockResolvedValue({ accessToken: 'jwt-1', activeOrgId: 'org-acme' })
    })

    const res = await fetchFn('https://gateway.example.com/v1/models', {
      headers: {
        'x-api-key': 'should-be-removed',
        'X-Custom': 'preserved'
      }
    })

    expect(res.status).toBe(200)
    expect(innerFetch).toHaveBeenCalledTimes(1)
    const sentHeaders = new Headers(innerFetch.mock.calls[0][1]?.headers)
    expect(sentHeaders.get('authorization')).toBe('Bearer jwt-1')
    expect(sentHeaders.get('x-dialogist-org')).toBe('org-acme')
    expect(sentHeaders.get('x-api-key')).toBeNull()
    expect(sentHeaders.get('x-custom')).toBe('preserved')
  })

  it('omits X-Dialogist-Org when activeOrgId is null', async () => {
    const innerFetch = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    const fetchFn = createDialogistFetch(innerFetch, {
      getAuthHeaderContext: vi.fn().mockResolvedValue({ accessToken: 'jwt-1', activeOrgId: null })
    })

    await fetchFn('https://gateway.example.com/v1/models', {
      headers: { 'X-Dialogist-Org': 'stale-org' }
    })

    const sentHeaders = new Headers(innerFetch.mock.calls[0][1]?.headers)
    expect(sentHeaders.get('authorization')).toBe('Bearer jwt-1')
    expect(sentHeaders.get('x-dialogist-org')).toBeNull()
  })

  it('refreshes token once and retries on HTTP 401', async () => {
    const innerFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))

    const getAuthHeaderContext = vi
      .fn()
      .mockResolvedValueOnce({ accessToken: 'stale-jwt', activeOrgId: 'org-1' })
      .mockResolvedValueOnce({ accessToken: 'fresh-jwt', activeOrgId: 'org-1' })

    const fetchFn = createDialogistFetch(innerFetch, { getAuthHeaderContext })
    const res = await fetchFn('https://gateway.example.com/v1/chat/completions', { method: 'POST', body: '{}' })

    expect(res.status).toBe(200)
    expect(getAuthHeaderContext).toHaveBeenNthCalledWith(1)
    expect(getAuthHeaderContext).toHaveBeenNthCalledWith(2, { forceRefresh: true })
    expect(innerFetch).toHaveBeenCalledTimes(2)
    expect(new Headers(innerFetch.mock.calls[1][1]?.headers).get('authorization')).toBe('Bearer fresh-jwt')
  })

  it('does not loop infinitely if retried request also returns 401', async () => {
    const innerFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockResolvedValueOnce(new Response('Still Unauthorized', { status: 401 }))

    const getAuthHeaderContext = vi
      .fn()
      .mockResolvedValueOnce({ accessToken: 'jwt-1', activeOrgId: 'org-1' })
      .mockResolvedValueOnce({ accessToken: 'jwt-2', activeOrgId: 'org-1' })

    const fetchFn = createDialogistFetch(innerFetch, { getAuthHeaderContext })
    const res = await fetchFn('https://gateway.example.com/v1/models')

    expect(res.status).toBe(401)
    expect(innerFetch).toHaveBeenCalledTimes(2)
  })
})
