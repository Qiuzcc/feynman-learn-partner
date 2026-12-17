import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { DocumentPage } from '@/features/knowledge-base/document-page'

export const Route = createFileRoute('/knowledge/$documentId')({
  component: KnowledgeDocumentRouteComponent,
})

function KnowledgeDocumentRouteComponent() {
  const { documentId } = Route.useParams()
  const layout = useWorkspaceLayout()
  return (
    <DocumentPage
      key={documentId}
      documentId={documentId}
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
