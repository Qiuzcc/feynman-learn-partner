import { ClientContext, noopClient } from '@/lib/telemetry'
import { useEffect, type ReactNode } from 'react'
import { RuntimeContext, preference, useConsent } from './context'
import type { ClientRuntime } from './runtime'
function BrowserPreference({ runtime }: { runtime: ClientRuntime }) {
  const { available } = useConsent()
  useEffect(() => {
    if (!available) return
    function sync(event?: StorageEvent) {
      if (event?.key && event.key !== preference) return
      try {
        runtime.setAllowed(localStorage.getItem(preference) === 'true')
      } catch {
        runtime.setAllowed(false)
      }
    }
    window.addEventListener('storage', sync)
    sync()
    return () => window.removeEventListener('storage', sync)
  }, [available, runtime])
  return null
}
export function TelemetryProvider({
  runtime,
  children,
}: {
  runtime?: ClientRuntime
  children: ReactNode
}) {
  return (
    <RuntimeContext.Provider value={runtime}>
      {runtime && <BrowserPreference runtime={runtime} />}
      <ClientContext.Provider value={runtime?.client ?? noopClient}>
        {children}
      </ClientContext.Provider>
    </RuntimeContext.Provider>
  )
}
