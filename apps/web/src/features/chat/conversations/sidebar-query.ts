import { queryOptions } from '@tanstack/react-query'
import type { Scope } from '@/lib/workspace'

import type { FolderSummary, SidebarRow } from '@/lib/http/rpc-types'
export type Key = string | null
export type PageState = {
  ids: string[]
  nextCursor: string | null
  initialized: boolean
  loading: boolean
  error: boolean
  stale: boolean
}
export type SidebarState = {
  revision: number
  mode: 'paged' | 'legacy' | 'loading'
  byId: Map<string, SidebarRow>
  pinnedIds: string[]
  folders: FolderSummary[]
  latestThreadId: string | null
  pages: Map<Key, PageState>
  error: boolean
}

export const sidebarKey = ['conversations', 'sidebar'] as const

export function sidebarOptions(
  scope: Scope,
  fetchSnapshot: () => Promise<SidebarState>,
) {
  return queryOptions({
    queryKey: sidebarKey,
    queryFn: fetchSnapshot,
    staleTime: 0,
    gcTime: Infinity,
    // Navigation awaits the first read to choose the initial conversation.
    refetchOnMount: false,
    enabled: query =>
      !scope.signal.aborted && query.state.data?.mode === 'paged',
    refetchOnWindowFocus: true,
    // Incremental page or mutation results can land before the fetch settles.
    structuralSharing: (oldData, newData) => {
      const previous = oldData as SidebarState | undefined
      const next = newData as SidebarState
      return previous && previous.revision > next.revision ? previous : next
    },
  })
}
