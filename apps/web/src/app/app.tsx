import { RouterProvider } from '@tanstack/react-router'
import { AppProviders } from './providers/app-providers'
import { router } from './router'

import { TelemetryProvider } from './telemetry/provider'
import type { ClientRuntime } from './telemetry/runtime'
export function App({ runtime }: { runtime?: ClientRuntime }) {
  return (
    <TelemetryProvider runtime={runtime}>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </TelemetryProvider>
  )
}
