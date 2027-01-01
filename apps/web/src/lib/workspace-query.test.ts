import { expect, it } from 'vitest'
import { testScope } from '@/test/scope'
import { getWorkspaceQueryClient } from './workspace-query'

it('isolates login lifetimes and retires a scope permanently', () => {
  const controller = new AbortController()
  const scope = { ...testScope, signal: controller.signal }
  const client = getWorkspaceQueryClient(scope)
  client.setQueryData(['example'], 1)
  expect(getWorkspaceQueryClient(scope)).toBe(client)
  expect(
    getWorkspaceQueryClient({
      ...scope,
      signal: new AbortController().signal,
    }).getQueryData(['example']),
  ).toBeUndefined()
  controller.abort()
  expect(client.getQueryCache().getAll()).toHaveLength(0)
  expect(() => getWorkspaceQueryClient(scope)).toThrow(
    expect.objectContaining({ name: 'AbortError' }),
  )
})
