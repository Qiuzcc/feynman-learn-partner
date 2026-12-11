import { createRootRoute } from '@tanstack/react-router'

import { AppShell } from '@/app/app-shell'
import { ConversationsProvider } from '@/features/chat/conversations-provider'
import { ChatRuntimeHost } from '@/features/chat/chat-runtime-host'
import { KnowledgeDocBridge } from '@/features/chat/knowledge-doc-bridge'
import { ChatRuntimeViewProvider } from '@/features/chat/chat-runtime-view-context'

export const Route = createRootRoute({
  component: RootComponent,
})

/** 全局布局：会话 Provider + 应用外壳；所有页面共享，切路由不重建。 */
function RootComponent() {
  return (
    <ConversationsProvider>
      <KnowledgeDocBridge>
        <ChatRuntimeViewProvider>
          <ChatRuntimeHost />
          <AppShell />
        </ChatRuntimeViewProvider>
      </KnowledgeDocBridge>
    </ConversationsProvider>
  )
}
