import { expect, it, vi } from 'vitest'

import { request } from './request'
import { isIdentityChanged, workspaceFetch } from './workspace-fetch'

function fixture(response = new Response(null, { status: 204 })) {
  const controller = new AbortController()
  const scope = {
    origin: location.origin,
    userId: 'A',
    kind: 'member' as const,
    epoch: 1,
    signal: controller.signal,
  }
  const transport = vi.fn<typeof fetch>(async () => response)
  const send = workspaceFetch(scope, transport)
  return { scope, controller, transport, send }
}

it('binds credentials and the original subject, preserving conditional headers', async () => {
  const { scope, send, transport } = fixture()
  scope.userId = 'B'
  await request(
    '/settings',
    { credentials: 'omit', headers: { 'If-Match': '"2"' } },
    send,
  )
  const sent = new Request(...transport.mock.calls[0]!)
  expect(sent.headers.get('X-Expected-User-Id')).toBe('A')
  expect(sent.credentials).toBe('include')
  expect(sent.redirect).toBe('error')
  expect(sent.headers.get('If-Match')).toBe('"2"')
})

it('sends cookies without a subject on public requests', async () => {
  const { transport } = fixture()
  await expect(
    request(
      '/auth/get-session',
      { headers: { 'X-Expected-User-Id': 'A' } },
      transport,
    ),
  ).resolves.toBeUndefined()
  const sent = new Request(...transport.mock.calls[0]!)
  expect(sent.credentials).toBe('include')
  expect(sent.headers.has('X-Expected-User-Id')).toBe(false)
})

it.each([
  '//other.test/path',
  new URL('https://other.test'),
  new Request('https://other.test'),
])('rejects foreign targets', async target => {
  const { send, transport } = fixture()
  await expect(send(target)).rejects.toThrow()
  expect(transport).not.toHaveBeenCalled()
})

it.each(['caller', 'workspace'])(
  'propagates %s cancellation to a stream',
  async source => {
    const caller = new AbortController()
    const stream = new Response('chunk')
    const { send, transport, controller } = fixture(stream)
    const result = await send('/stream', { signal: caller.signal })
    expect(result).toBe(stream)
    expect(result.bodyUsed).toBe(false)
    const sent = new Request(...transport.mock.calls[0]!)
    expect(sent.signal.aborted).toBe(false)
    ;(source === 'caller' ? caller : controller).abort()
    expect(sent.signal.aborted).toBe(true)
  },
)

it.each(['identity_changed', 'version_conflict'])(
  'distinguishes %s without consuming the response',
  async error => {
    const { send } = fixture(Response.json({ error }, { status: 409 }))
    const response = await send('/settings')
    expect(await isIdentityChanged(response)).toBe(error === 'identity_changed')
    expect(response.bodyUsed).toBe(false)
    await expect(
      request('/settings', {}, async () => response),
    ).rejects.toMatchObject({ status: 409, code: error })
  },
)
