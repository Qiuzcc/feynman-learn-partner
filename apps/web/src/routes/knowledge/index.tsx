import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { KnowledgePage } from '@/features/knowledge-base/knowledge-page'

export const Route = createFileRoute('/knowledge/')({
  component: KnowledgeRouteComponent,
})

function KnowledgeRouteComponent() {
  const layout = useWorkspaceLayout()
  return (
    <KnowledgePage
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
