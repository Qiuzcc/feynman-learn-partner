import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { createFileRoute } from '@tanstack/react-router'

import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { useConversations } from '@/features/chat/conversations/conversations-provider'
import { ChatPage } from '@/features/chat/pages/chat-page'

export const Route = createFileRoute('/chat/$threadId')({
  component: ChatRouteComponent,
})

function ChatRouteComponent() {
  const layout = useWorkspaceLayout()
  const { threadId } = Route.useParams()
  const scope = useWorkspaceScope()
  const { loadedThreadId } = useConversations()
  if (scope.signal.aborted) return null
  // URL 提交可能晚于草稿转正；遮蔽不匹配的内容，但保留运行时挂载点。
  const switching = loadedThreadId !== null && loadedThreadId !== threadId
  return (
    <div className="h-full" hidden={switching} inert={switching}>
      <ChatPage
        sidebarCollapsed={layout.sidebarCollapsed}
        onToggleSidebar={layout.onToggleSidebar}
      />
    </div>
  )
}
