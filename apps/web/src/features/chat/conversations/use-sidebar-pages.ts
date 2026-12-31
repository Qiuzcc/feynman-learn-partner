import { useMemo, useSyncExternalStore, useEffect } from 'react'
import type { Scope } from '@/lib/workspace'
import { createSidebarStore } from './sidebar-state'

export function useSidebarPages(scope: Scope) {
  const store = useMemo(() => createSidebarStore(scope), [scope])
  const state = useSyncExternalStore(store.subscribe, store.snapshot)
  useEffect(() => {
    const focus = () => {
      if (store.snapshot().mode === 'paged')
        void store.refresh().catch(() => {})
    }
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [store])
  return useMemo(() => ({ ...store, state }), [state, store])
}
export type Sidebar = ReturnType<typeof useSidebarPages>
