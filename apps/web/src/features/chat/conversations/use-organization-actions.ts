import type { PinIntent } from './sidebar-projection'
import { useCallback, useMemo, useState } from 'react'
import type { Scope } from '@/lib/workspace'
import { useMutation, useMutationState } from '@tanstack/react-query'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { runExclusive } from './organization-writes'
import type { OrganizationChange, SidebarRow } from '@/lib/http/rpc-types'
import { ConversationApiError } from '@/lib/http/request'
import type { Sidebar } from './use-sidebar-pages'
import * as api from './organization-api'

export function useOrganizationActions(
  scope: Scope,
  {
    snapshot,
    applyRow,
    applyFolderName,
    reconcile,
    invalidate,
    resolve,
  }: Sidebar,
) {
  const client = useMemo(() => getWorkspaceQueryClient(scope), [scope])
  const [pending, setPending] = useState(new Set<string>())
  const [reveal, setReveal] = useState<{ id: string } | null>(null)
  const recover = useCallback(
    (error: unknown) => {
      if (
        !scope.signal.aborted &&
        (!(error instanceof ConversationApiError) ||
          [403, 404, 409].includes(error.status) ||
          error.status >= 500)
      )
        void reconcile().catch(() => {})
    },
    [scope, reconcile],
  )
  const run = useCallback(
    <T>(
      resource: 'folder' | 'create',
      id: string,
      operation: string,
      work: () => Promise<T>,
    ) =>
      runExclusive(scope, resource, id, operation, async () => {
        const key = resource + ':' + id
        setPending(old => new Set(old).add(key))
        try {
          return await work()
        } catch (error) {
          recover(error)
          throw error
        } finally {
          if (!scope.signal.aborted)
            setPending(old => {
              const next = new Set(old)
              next.delete(key)
              return next
            })
        }
      }),
    [scope, recover],
  )
  const accept = useCallback(
    (row: SidebarRow) => {
      if (scope.signal.aborted) return
      const id = row.conversation.id
      const old = snapshot().byId.get(id)
      applyRow(old ? { ...row, conversation: old.conversation } : row)
      if (!snapshot().byId.has(id)) return
      setReveal({ id })
      const pages = new Set<string | null>()
      if (old && !old.pinnedAt) pages.add(old.folderId)
      if (!row.pinnedAt) pages.add(row.folderId)
      invalidate([...pages])
    },
    [scope, snapshot, applyRow, invalidate],
  )
  const { mutateAsync: move } = useMutation(
    {
      mutationKey: ['chat', 'thread', 'move'],
      mutationFn: async ({
        id,
        folderId,
      }: {
        id: string
        folderId: string | null
      }) => {
        scope.signal.throwIfAborted()
        try {
          return await api.organizeConversation(scope, id, {
            action: 'move',
            folderId,
          })
        } catch (error) {
          // A lost response can hide a committed move into a collapsed folder.
          if (
            scope.signal.aborted ||
            (error instanceof ConversationApiError &&
              error.status < 500 &&
              error.status !== 408)
          )
            throw error
          const row = await api.getSidebarRow(scope, id).catch(() => null)
          if (row && row.folderId === folderId && !row.pinnedAt) return row
          throw error
        }
      },
      onSuccess: accept,
      onError: recover,
    },
    client,
  )
  const { mutateAsync: pin } = useMutation(
    {
      mutationKey: ['chat', 'thread', 'pin'],
      mutationFn: ({ id, pinned }: PinIntent) => {
        scope.signal.throwIfAborted()
        return api.organizeConversation(scope, id, { action: 'pin', pinned })
      },
      onSuccess: accept,
      onError: recover,
    },
    client,
  )
  const { mutateAsync: rename } = useMutation(
    {
      mutationKey: ['chat', 'folder', 'rename'],
      mutationFn: ({ id, name }: { id: string; name: string }) => {
        scope.signal.throwIfAborted()
        return api.renameFolder(scope, id, name)
      },
      onSuccess: (folder, { id }) => {
        if (scope.signal.aborted) return
        applyFolderName(id, folder.name)
        void reconcile().catch(() => {})
      },
      onError: recover,
    },
    client,
  )
  const renaming = useMutationState(
    {
      filters: { mutationKey: ['chat', 'folder', 'rename'], status: 'pending' },
      select: m => (m.state.variables as { id: string }).id,
    },
    client,
  )
  const pins = useMutationState(
    {
      filters: { mutationKey: ['chat', 'thread', 'pin'], status: 'pending' },
      select: m => m.state.variables as PinIntent,
    },
    client,
  )
  const writing = useMutationState(
    {
      filters: { mutationKey: ['chat', 'thread'], status: 'pending' },
      select: m => (m.state.variables as { id: string }).id,
    },
    client,
  )
  const change = useCallback(
    (id: string, change: OrganizationChange) => {
      return runExclusive(
        scope,
        'thread',
        id,
        JSON.stringify(change),
        async () => {
          if (change.action === 'move')
            await move({ id, folderId: change.folderId })
          else await pin({ id, pinned: change.pinned })
        },
      )
    },
    [scope, move, pin],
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
      pins,
      reveal,
      refreshThread,
      pin: (id: string, pinned: boolean) =>
        change(id, { action: 'pin', pinned }),
      move: (id: string, folderId: string | null) =>
        change(id, { action: 'move', folderId }),
      createFolder: (name: string) =>
        run('create', 'folder', name, async () => {
          const folder = await api.createFolder(scope, name)
          await reconcile().catch(() => {})
          return folder
        }),
      renameFolder: (id: string, name: string) =>
        runExclusive(scope, 'folder', id, 'rename:' + name, async () => {
          await rename({ id, name })
        }),
      removeFolder: (id: string) =>
        run('folder', id, 'delete', async () => {
          await api.deleteFolder(scope, id)
          await reconcile().catch(() => {})
        }),
      isPending: (id: string) => writing.includes(id),
      isFolderPending: (id: string) =>
        renaming.includes(id) || pending.has('folder:' + id),
    }),
    [
      pins,
      change,
      writing,
      rename,
      renaming,
      pending,
      reconcile,
      reveal,
      run,
      scope,
      refreshThread,
    ],
  )
}
export type OrganizationActions = ReturnType<typeof useOrganizationActions>
