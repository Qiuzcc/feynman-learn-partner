import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Scope } from '@/lib/workspace'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { createSidebarStore } from './sidebar-state'

export function useSidebarPages(scope: Scope) {
  const store = createSidebarStore(scope)
  const { data: state = store.snapshot() } = useQuery(
    store.options,
    getWorkspaceQueryClient(scope),
  )
  return useMemo(() => ({ ...store, state }), [state, store])
}
export type Sidebar = ReturnType<typeof useSidebarPages>
