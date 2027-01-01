import type { ConversationMessagesPage } from '@/lib/http/rpc-types'
import type { ChatRuntimeRegistry } from './chat-runtime-registry'
import type { Scope } from '@/lib/workspace'
import type { ConversationsContextValue as CV } from './conversations-context'
import type { useConversationList } from './use-conversation-list'
export type ConversationControls = {
  intent: ReturnType<
    typeof import('./use-navigation-intent').useNavigationIntent
  >['intent']
  issue: (issue: import('./conversations-context').WriteIssue) => void
  isGenerating: (id: string) => boolean
  getLoadedId: () => string | null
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
export type DraftControls = Required<
  Pick<
    CV,
    | 'draftModelConfig'
    | 'setDraftModelConfig'
    | 'ensureDraftThread'
    | 'create'
    | 'createInFolder'
    | 'draftFolderId'
    | 'failedMoves'
    | 'retryMove'
  >
> & {
  clearFailedMove: (id: string) => void
  openDraft: (replace?: boolean) => void
}
