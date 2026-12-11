import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { ChatPage } from '@/features/chat/chat-page'

export const Route = createFileRoute('/chat/$threadId')({
  component: ChatRouteComponent,
})

function ChatRouteComponent() {
  const layout = useWorkspaceLayout()
  return (
    <ChatPage
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
