import { useSyncExternalStore } from 'react'

import { IS_DESKTOP } from '@/lib/config'

function subscribe(onStoreChange: () => void) {
  window.addEventListener('resize', onStoreChange)
  return () => window.removeEventListener('resize', onStoreChange)
}

function getSnapshot() {
  return window.innerWidth < window.screen.width
}

function getServerSnapshot() {
  return false
}

export function useDesktopTrafficLightInset(
  sidebarCollapsed: boolean,
): boolean {
  const isWindowed = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  )

  return IS_DESKTOP && sidebarCollapsed && isWindowed
}
