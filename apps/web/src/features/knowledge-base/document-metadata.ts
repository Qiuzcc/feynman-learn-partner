import { skipToken, useQuery } from '@tanstack/react-query'
import type { KnowledgeDocumentSummary } from '@/lib/http/rpc-types'
import type { Scope } from '@/lib/workspace'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { reconcileLibrary } from './library-query'

type Metadata = Pick<
  KnowledgeDocumentSummary,
  'title' | 'favorite' | 'updatedAt'
>
type Entry = {
  data: Partial<Metadata>
  revisions: Record<keyof Metadata, number>
}
const key = (id: string) => ['knowledge', 'document-meta', id] as const
const empty = (): Entry => ({
  data: {},
  revisions: { title: 0, favorite: 0, updatedAt: 0 },
})

export function useDocumentMetadata(scope: Scope, id: string) {
  return useQuery<Entry>({
    queryKey: key(id),
    queryFn: skipToken,
    subscribed: !scope.signal.aborted,
    gcTime: 300_000,
  }).data?.data
}

export function beginVisit(scope: Scope, id: string) {
  const client = getWorkspaceQueryClient(scope)
  const initial =
    client.getQueryData<Entry>(key(id)) ??
    client.setQueryData<Entry>(key(id), empty())!
  return ({ title, favorite, updatedAt }: Metadata) => {
    if (scope.signal.aborted) return
    client.setQueryData<Entry>(key(id), old => {
      if (!old) return
      const { data, revisions } = old
      return {
        revisions,
        data: {
          title:
            revisions.title === initial.revisions.title ? title : data.title,
          favorite:
            revisions.favorite === initial.revisions.favorite
              ? favorite
              : data.favorite,
          updatedAt:
            revisions.updatedAt === initial.revisions.updatedAt
              ? updatedAt
              : data.updatedAt,
        },
      }
    })
  }
}

export function confirmMetadata(
  scope: Scope,
  id: string,
  patch: Partial<Metadata>,
) {
  if (scope.signal.aborted) return
  getWorkspaceQueryClient(scope).setQueryData<Entry>(key(id), old => {
    if (!old) return
    const revisions = { ...old.revisions }
    for (const field of Object.keys(patch) as (keyof Metadata)[])
      revisions[field]++
    return { data: { ...old.data, ...patch }, revisions }
  })
  reconcileLibrary(scope, { type: 'update', id, patch })
}

export function forgetDocument(scope: Scope, id: string) {
  if (scope.signal.aborted) return
  getWorkspaceQueryClient(scope).removeQueries({
    queryKey: key(id),
    exact: true,
  })
  reconcileLibrary(scope, { type: 'delete', id })
}
