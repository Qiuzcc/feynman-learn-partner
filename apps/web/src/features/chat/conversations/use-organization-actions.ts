import { useCallback, useMemo, useRef, useState } from 'react'
import type { Scope } from '@/lib/workspace'
import type { OrganizationChange } from '@/lib/http/rpc-types'
import { ConversationApiError } from '@/lib/http/request'
import type { Sidebar } from './use-sidebar-pages'
import * as api from './organization-api'

export function useOrganizationActions(
  scope: Scope,
  { snapshot, applyRow, reconcile, invalidate, resolve }: Sidebar,
) {
  const requests = useRef(new Map<string, Promise<unknown>>())
  const [pending, setPending] = useState(new Set<string>())
  const [reveal, setReveal] = useState<{ id: string } | null>(null)
  const run = useCallback(
    <T>(key: string, work: () => Promise<T>) => {
      const active = requests.current
      const previous = active.get(key)
      if (previous) return previous as Promise<T>
      const task = work()
        .catch(error => {
          if (
            error instanceof ConversationApiError &&
            [404, 409].includes(error.status)
          )
            void reconcile().catch(() => {})
          throw error
        })
        .finally(() => {
          active.delete(key)
          if (!scope.signal.aborted) setPending(new Set(active.keys()))
        })
      active.set(key, task)
      setPending(new Set(active.keys()))
      return task
    },
    [reconcile, scope],
  )
  const change = useCallback(
    (id: string, change: OrganizationChange) =>
      run(id, async () => {
        const row = await api.organizeConversation(scope, id, change)
        const old = snapshot().byId.get(id)
        applyRow(row)
        setReveal({ id })
        invalidate([
          ...(old && !old.pinnedAt ? [old.folderId] : []),
          ...(!row.pinnedAt ? [row.folderId] : []),
        ])
      }),
    [scope, applyRow, invalidate, run, snapshot],
  )
  const refreshThread = useCallback(
    async (id: string) => {
      if (snapshot().mode !== 'paged') return
      try {
        const row = await resolve(id, true)
        if (row && !row.pinnedAt) invalidate([row.folderId])
      } catch {
        /* The next visibility refresh retries without changing the chat runtime. */
      }
    },
    [snapshot, resolve, invalidate],
  )
  return useMemo(
    () => ({
      reveal,
      refreshThread,
      pin: (id: string, pinned: boolean) =>
        change(id, { action: 'pin', pinned }),
      move: (id: string, folderId: string | null) =>
        change(id, { action: 'move', folderId }),
      createFolder: (name: string) =>
        run('create-folder', async () => {
          const folder = await api.createFolder(scope, name)
          await reconcile().catch(() => {})
          return folder
        }),
      renameFolder: (id: string, name: string) =>
        run(id, async () => {
          await api.renameFolder(scope, id, name)
          await reconcile().catch(() => {})
        }),
      removeFolder: (id: string) =>
        run(id, async () => {
          await api.deleteFolder(scope, id)
          await reconcile().catch(() => {})
        }),
      isPending: (id: string) => pending.has(id),
    }),
    [change, pending, reconcile, reveal, run, scope, refreshThread],
  )
}
export type OrganizationActions = ReturnType<typeof useOrganizationActions>
