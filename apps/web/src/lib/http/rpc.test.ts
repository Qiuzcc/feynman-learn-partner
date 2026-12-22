import { it, expect, vi } from 'vitest'
import { publicClient, workspaceClient, readJson, readEmpty } from './rpc'

it('queries identity before workspace binding and rejects stale data after switching users', async () => {
  const controller = new AbortController()
  const scope = {
    origin: location.origin,
    userId: 'one',
    kind: 'member' as const,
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
it.each([readJson, readEmpty])('错误响应也受工作区取消约束 %s', async read => {
  for (const when of ['before', 'during', 'active']) {
    const controller = new AbortController()
    const response = Response.json(
      { error: 'Settings version conflict', results: ['old'] },
      { status: 409 },
    )
    const parse = vi.spyOn(response, 'json')
    if (when === 'before') controller.abort()
    if (when === 'during')
      parse.mockImplementation(async () => {
        controller.abort()
        return { error: 'old' }
      })
    const result = read(response as Response & { ok: false }, controller.signal)
    if (when === 'active')
      await expect(result).rejects.toMatchObject({
        status: 409,
        message: 'Settings version conflict',
      })
    else await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    if (when === 'before') expect(parse).not.toHaveBeenCalled()
  }
})
