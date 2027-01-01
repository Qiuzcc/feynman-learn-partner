import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { chatPage } from '@/app/page-loaders'

export const Route = createFileRoute('/chat/$threadId')({
  component: ChatRouteComponent,
})

function ChatRouteComponent() {
  const layout = useWorkspaceLayout()
  const { threadId } = Route.useParams()
  const scope = useWorkspaceScope()
  if (scope.signal.aborted) return null
  return (
    <chatPage.View
      routeThreadId={threadId}
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
