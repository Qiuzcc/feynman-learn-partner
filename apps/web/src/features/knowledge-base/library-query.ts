import { queryOptions, useQueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type {
  KnowledgeDocumentListOptions,
  KnowledgeDocumentSummary,
} from '@/lib/http/rpc-types'
import type { Scope } from '@/lib/workspace'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { knowledgeApi } from './api'

const prefix = ['knowledge', 'documents'] as const
type List = { documents: KnowledgeDocumentSummary[]; fullReadAt: number | null }

export function libraryOptions(
  scope: Scope,
  options: KnowledgeDocumentListOptions,
) {
  const { tab, query, sort } = options
  return queryOptions({
    queryKey: [...prefix, tab, query, sort] as const,
    staleTime: 0,
    gcTime: 300_000,
    enabled: !scope.signal.aborted,
    queryFn: async ({ signal }): Promise<List> => {
      const combined = AbortSignal.any([signal, scope.signal])
      // Skip a StrictMode mount released before dispatch.
      await Promise.resolve()
      combined.throwIfAborted()
      const documents = await knowledgeApi({
        ...scope,
        signal: combined,
      }).listKnowledgeDocuments(options)
      combined.throwIfAborted()
      return {
        documents,
        fullReadAt: tab === 'recent' && !query.trim() ? Date.now() : null,
      }
    },
  })
}

// Only an unfiltered read can establish a count. Never fetch just for the badge.
export function useLibraryTotal() {
  const client = useQueryClient()
  const cache = client.getQueryCache()
  function count() {
    let latest: List | undefined
    for (const [, list] of client.getQueriesData<List>({
      queryKey: [...prefix, 'recent'],
    })) {
      if (
        list?.fullReadAt != null &&
        list.fullReadAt >= (latest?.fullReadAt ?? 0)
      )
        latest = list
    }
    return latest?.documents.length
  }
  return useSyncExternalStore(cache.subscribe.bind(cache), count, count)
}

type Change =
  | { type: 'import' }
  | { type: 'delete'; id: string }
  | {
      type: 'update'
      id: string
      patch: Partial<
        Pick<
          KnowledgeDocumentSummary,
          'favorite' | 'updatedAt' | 'title' | 'lastAccessedAt'
        >
      >
    }

export function reconcileLibrary(scope: Scope, change: Change) {
  if (scope.signal.aborted) return
  const client = getWorkspaceQueryClient(scope)
  const filter = { queryKey: prefix }
  // Cancel before patching: reverting a pre-write read later could restore a deleted row.
  void client.cancelQueries(filter)
  for (const [key, list] of client.getQueriesData<List>(filter)) {
    if (!list) continue
    let documents = list.documents
    if (
      change.type === 'delete' ||
      (change.type === 'update' &&
        key[2] === 'favorites' &&
        change.patch.favorite === false)
    )
      documents = documents.filter(row => row.id !== change.id)
    else if (change.type === 'update')
      documents = documents.map(row =>
        row.id === change.id ? { ...row, ...change.patch } : row,
      )
    client.setQueryData<List>(key, {
      documents,
      fullReadAt: change.type === 'update' ? list.fullReadAt : null,
    })
  }
  void client.invalidateQueries(filter)
}
