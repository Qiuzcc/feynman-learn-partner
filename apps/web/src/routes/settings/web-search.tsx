import { createFileRoute } from '@tanstack/react-router'

import { WebSearchSettings } from '@/features/settings/web-search-settings'

export const Route = createFileRoute('/settings/web-search')({
  component: WebSearchRouteComponent,
})

function WebSearchRouteComponent() {
  return <WebSearchSettings />
}
