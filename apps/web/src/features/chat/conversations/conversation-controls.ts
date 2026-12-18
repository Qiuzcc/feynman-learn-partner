import type { ConversationMessagesPage } from '@feynman-learn-partner/contracts'
import type { ChatRuntimeRegistry } from '../runtime/chat-runtime-registry'
import type { Scope } from '@/lib/workspace'
import type { ConversationsContextValue as CV } from './conversations-context'
import type { useConversationList } from './use-conversation-list'
export type ConversationControls = {
  scope: Scope
  pathname: string
  pending: boolean
  loadedThreadId: string | null
  setLoadedThreadId: (id: string | null) => void
  setPage: (page: ConversationMessagesPage) => void
  clearDirty: (id: string) => void
  isDirty: (id: string) => boolean
  registry: ChatRuntimeRegistry
  list: ReturnType<typeof useConversationList>
  runTransition: (operation: () => Promise<void>) => Promise<boolean>
  setError: (error: string | null) => void
}
export type DraftControls = Pick<
  CV,
  'draftModelConfig' | 'setDraftModelConfig' | 'ensureDraftThread' | 'create'
> & { openDraft: (replace?: boolean) => void }
