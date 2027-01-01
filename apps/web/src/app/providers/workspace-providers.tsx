import { QueryClientProvider } from '@tanstack/react-query'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { useRouter } from '@tanstack/react-router'
import { AssessmentProvider } from '@/features/retelling/assessment-provider'
import { MermaidProvider } from '@/components/markdown/mermaid/provider'
import type { Scope } from '@/lib/workspace'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { WorkspaceMask } from '@/components/workspace/workspace-mask'
import { ConversationsProvider } from '@/features/chat/conversations/conversations-provider'
import { WorkspacePreload } from '../workspace/workspace-preload'
import { AppShell } from '../app-shell'
import { ChatRuntimeHost } from '@/features/chat/runtime/chat-runtime-host'
import { KnowledgeDocBridge } from '@/features/chat/integrations/knowledge-doc-bridge'
import { ChatRuntimeViewProvider } from '@/features/chat/runtime/chat-runtime-view-context'

export function WorkspaceProviders({
  scope,
  masked,
  skipSuggestions,
}: {
  scope: Scope
  masked: boolean
  skipSuggestions: boolean
}) {
  const router = useRouter()
  function openSession(sessionId: string) {
    if (router.state.location.pathname !== `/retellings/${sessionId}`)
      void router.navigate({
        to: '/retellings/$sessionId',
        params: { sessionId },
      })
  }
  return (
    // 让出页面空间并遮住旧内容，同时保留虚拟消息列表的测量尺寸。
    <div
      inert={masked}
      style={
        masked
          ? { position: 'fixed', inset: 0, visibility: 'hidden', opacity: 0 }
          : undefined
      }
    >
      <WorkspaceMask.Provider value={masked}>
        <WorkspaceScopeProvider scope={scope}>
          <QueryClientProvider client={getWorkspaceQueryClient(scope)}>
            <MermaidProvider scope={scope}>
              <ConversationsProvider skipSuggestions={skipSuggestions}>
                <KnowledgeDocBridge>
                  <ChatRuntimeViewProvider>
                    <ChatRuntimeHost />
                    <AssessmentProvider onOpen={openSession}>
                      <WorkspacePreload scope={scope} masked={masked}>
                        <AppShell />
                      </WorkspacePreload>
                    </AssessmentProvider>
                  </ChatRuntimeViewProvider>
                </KnowledgeDocBridge>
              </ConversationsProvider>
            </MermaidProvider>
          </QueryClientProvider>
        </WorkspaceScopeProvider>
      </WorkspaceMask.Provider>
    </div>
  )
}
