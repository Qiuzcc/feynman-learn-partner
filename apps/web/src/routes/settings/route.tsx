import { createFileRoute } from '@tanstack/react-router'

import { SettingsRouteLayout } from '@/features/settings/settings-layout'
import { rememberSettingsRoute } from '@/features/settings/settings-route-storage'

export const Route = createFileRoute('/settings')({
  beforeLoad: ({ location }) => {
    rememberSettingsRoute(location.pathname)
  },
  component: SettingsRouteLayout,
})
