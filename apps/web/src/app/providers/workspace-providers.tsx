import type { Scope } from '@/lib/workspace'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { WorkspaceMask } from '@/components/workspace/workspace-mask'
import { ConversationsProvider } from '@/features/chat/conversations/conversations-provider'
import { AppShell } from '../app-shell'
import { DraftTransfer } from '../workspace/draft-transfer'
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
  return (
    <div hidden={masked} inert={masked}>
      <WorkspaceMask.Provider value={masked}>
        <WorkspaceScopeProvider scope={scope}>
          <ConversationsProvider skipSuggestions={skipSuggestions}>
            <KnowledgeDocBridge>
              <ChatRuntimeViewProvider>
                <ChatRuntimeHost />
                <DraftTransfer />
                <AppShell />
              </ChatRuntimeViewProvider>
            </KnowledgeDocBridge>
          </ConversationsProvider>
        </WorkspaceScopeProvider>
      </WorkspaceMask.Provider>
    </div>
  )
}
