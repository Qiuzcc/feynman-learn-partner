import { createFileRoute } from '@tanstack/react-router'

import { ModelSettings } from '@/features/settings/model-settings'

export const Route = createFileRoute('/settings/models')({
  component: ModelsRouteComponent,
})

function ModelsRouteComponent() {
  return <ModelSettings />
}
