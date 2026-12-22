import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { knowledgePage } from '@/app/page-loaders'

export const Route = createFileRoute('/knowledge/')({
  component: KnowledgeRouteComponent,
})

function KnowledgeRouteComponent() {
  const layout = useWorkspaceLayout()
  return (
    <knowledgePage.View
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
