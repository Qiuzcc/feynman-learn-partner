import { createFileRoute } from '@tanstack/react-router'

import { SettingsRouteLayout } from '@/features/settings/settings-layout'

export const Route = createFileRoute('/settings')({
  component: SettingsRouteLayout,
})
