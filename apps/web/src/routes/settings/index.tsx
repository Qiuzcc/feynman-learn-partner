import { createFileRoute, redirect } from '@tanstack/react-router'

import { getCachedSettingsRoute } from '@/features/settings/settings-route-storage'

export const Route = createFileRoute('/settings/')({
  beforeLoad: () => {
    throw redirect({
      to: getCachedSettingsRoute() ?? '/settings/models',
      replace: true,
    })
  },
})
