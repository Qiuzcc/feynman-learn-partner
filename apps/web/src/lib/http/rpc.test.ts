import { it, expect, vi } from 'vitest'
import { publicClient, workspaceClient, readJson } from './rpc'

it('queries identity before workspace binding and rejects stale data after switching users', async () => {
  const controller = new AbortController()
  const scope = {
    origin: location.origin,
    userId: 'one',
    epoch: 1,
    signal: controller.signal,
  }
  const send = vi.fn<typeof fetch>(async () =>
    Response.json({ userId: 'one', resourceId: 'one' }),
  )
  await publicClient(scope.origin, send).identity.$get()
  expect(
    new Headers(send.mock.calls[0]?.[1]?.headers).has('X-Expected-User-Id'),
  ).toBe(false)
  const response = await workspaceClient(scope, send).identity.$get()
  expect(
    new Headers(send.mock.calls[1]?.[1]?.headers).get('X-Expected-User-Id'),
  ).toBe('one')
  controller.abort()
  await expect(readJson(response, scope.signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
})
