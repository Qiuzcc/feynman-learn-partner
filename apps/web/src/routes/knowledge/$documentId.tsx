import { LoadingSequence } from '@/components/ui/feedback'
import { useEffect } from 'react'
import { preloadMarkdownEditor } from '@/components/markdown/async-markdown-editor'
import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { documentPage } from '@/app/page-loaders'

export const Route = createFileRoute('/knowledge/$documentId')({
  component: KnowledgeDocumentRouteComponent,
})

function KnowledgeDocumentRouteComponent() {
  const { documentId } = Route.useParams()
  const layout = useWorkspaceLayout()
  useEffect(() => {
    // 用户已进入详情，与页面脚本并行准备编辑器。
    void preloadMarkdownEditor().catch(() => {})
  }, [documentId])
  return (
    <LoadingSequence key={documentId}>
      <documentPage.View
        documentId={documentId}
        sidebarCollapsed={layout.sidebarCollapsed}
        onToggleSidebar={layout.onToggleSidebar}
      />
    </LoadingSequence>
  )
}
