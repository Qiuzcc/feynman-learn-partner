import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { SettingsPlaceholder } from './-settings-placeholder'

export const Route = createFileRoute('/settings/')({
  component: SettingsRouteComponent,
})

function SettingsRouteComponent() {
  const layout = useWorkspaceLayout()
  return (
    <SettingsPlaceholder
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
