import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { documentPage } from '@/app/page-loaders'

export const Route = createFileRoute('/knowledge/$documentId')({
  component: KnowledgeDocumentRouteComponent,
})

function KnowledgeDocumentRouteComponent() {
  const { documentId } = Route.useParams()
  const layout = useWorkspaceLayout()
  return (
    <documentPage.View
      key={documentId}
      documentId={documentId}
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
