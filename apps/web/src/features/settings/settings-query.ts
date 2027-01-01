import { queryOptions } from '@tanstack/react-query'
import type { Scope } from '@/lib/workspace'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { settingsApi, type SettingsView } from './api'

const queryKey = ['settings'] as const
const filter = { queryKey, exact: true }

export function settingsOptions(scope: Scope) {
  return queryOptions({
    queryKey,
    staleTime: 60_000,
    gcTime: Infinity,
    queryFn: async () => {
      // Only leaving the workspace should abort the shared transport.
      scope.signal.throwIfAborted()
      if (scope.kind !== 'member') throw Error('需要登录')
      const view = await settingsApi(scope)
        .getSettings()
        .catch((error: unknown) => {
          scope.signal.throwIfAborted()
          // Do not keep transport errors with attached response data in Query.
          throw new Error(
            error instanceof Error && error.constructor === Error
              ? error.message
              : '加载设置失败，请重试',
          )
        })
      const current =
        getWorkspaceQueryClient(scope).getQueryData<SettingsView>(queryKey)
      if (current && current.version > view.version)
        throw Error('设置版本已过期，请重试')
      return view
    },
  })
}

export async function acceptSettings(scope: Scope, view: SettingsView) {
  if (scope.signal.aborted) return
  const client = getWorkspaceQueryClient(scope)
  const previous = client.getQueryData<SettingsView>(queryKey)
  if (previous && previous.version > view.version) return
  await client.cancelQueries(filter)
  if (scope.signal.aborted) return
  client.setQueryData<SettingsView>(queryKey, current =>
    current && current.version > view.version ? undefined : view,
  )
}

export async function readSettings(scope: Scope, mode: 'force' | 'reconcile') {
  const client = getWorkspaceQueryClient(scope)
  if (mode === 'reconcile') await client.cancelQueries(filter)
  scope.signal.throwIfAborted()
  return client.fetchQuery({ ...settingsOptions(scope), staleTime: 0 })
}

export function markSettingsStale(scope: Scope) {
  if (scope.signal.aborted) return
  const client = getWorkspaceQueryClient(scope)
  void client.cancelQueries(filter)
  void client.invalidateQueries({ ...filter, refetchType: 'none' })
}
