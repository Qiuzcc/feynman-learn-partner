import { useSyncExternalStore } from 'react'

import { IS_DESKTOP } from '@/lib/config'

function subscribe(onStoreChange: () => void) {
  if (!IS_DESKTOP) return () => {}
  const observer = new MutationObserver(onStoreChange)
  observer.observe(document.documentElement, {
    attributeFilter: ['data-desktop-fullscreen'],
  })
  return () => observer.disconnect()
}

function getSnapshot() {
  return !document.documentElement.hasAttribute('data-desktop-fullscreen')
}

function getServerSnapshot() {
  return false
}

export function useDesktopWindowed(): boolean {
  const isWindowed = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  )

  return IS_DESKTOP && isWindowed
}

export function useDesktopTrafficLightInset(
  sidebarCollapsed: boolean,
): boolean {
  return useDesktopWindowed() && sidebarCollapsed
}
