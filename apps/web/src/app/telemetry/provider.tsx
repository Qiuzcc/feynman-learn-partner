import { ClientContext, noopClient } from '@/lib/telemetry'
import type { ReactNode } from 'react'
import { RuntimeContext } from './context'
import type { ClientRuntime } from './runtime'
export function TelemetryProvider({
  runtime,
  children,
}: {
  runtime?: ClientRuntime
  children: ReactNode
}) {
  return (
    <RuntimeContext.Provider value={runtime}>
      <ClientContext.Provider value={runtime?.client ?? noopClient}>
        {children}
      </ClientContext.Provider>
    </RuntimeContext.Provider>
  )
}
