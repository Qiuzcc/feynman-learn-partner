import { QueryClient } from '@tanstack/react-query'
import type { Scope } from './workspace'

const clients = new WeakMap<Scope, QueryClient>()

export function getWorkspaceQueryClient(scope: Scope): QueryClient {
  scope.signal.throwIfAborted()
  const existing = clients.get(scope)
  if (existing) return existing
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnReconnect: false,
        networkMode: 'always',
      },
      mutations: { retry: false, networkMode: 'always' },
    },
  })
  clients.set(scope, client)
  scope.signal.addEventListener(
    'abort',
    () => {
      clients.delete(scope)
      client.clear()
    },
    { once: true },
  )
  return client
}
