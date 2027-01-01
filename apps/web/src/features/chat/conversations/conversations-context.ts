import type { UIMessage } from 'ai'
import { useShallow } from 'zustand/react/shallow'
import type { createRuntimeStore } from './runtime-store'
import { createContext, useContext, useSyncExternalStore } from 'react'

import type {
  ConversationDTO,
  ConversationMessagesPage,
  ConversationModelConfigInput,
} from '@/lib/http/rpc-types'

import type { ChatRuntimeRegistry } from './chat-runtime-registry'

export const DRAFT_THREAD_ID = 'new'

export type WriteIssue = {
  id: string
  action?: 'verify-delete' | 'open-fork'
  targetId?: string
  operation: 'rename' | 'fork' | 'delete'
  message: string
  messageId?: string
}
export type ConversationsContextValue = Pick<
  ChatRuntimeRegistry,
  | 'records'
  | 'activeRuntimeKey'
  | 'runningRuntimeKeys'
  | 'runningThreadIds'
  | 'canStartRun'
  | 'attachRuntime'
  | 'updateRuntimeRunning'
  | 'updateRuntimeHasMessages'
  | 'tryReserveRun'
  | 'releaseRun'
> & {
  organization?: import('./use-organization-actions').OrganizationActions
  sidebar?: import('./use-sidebar-pages').Sidebar
  isDeleting: (id: string) => boolean
  isDeleted: (id: string) => boolean
  conversations: ConversationDTO[]
  draftModelConfig: ConversationModelConfigInput | null
  setDraftModelConfig: (input: ConversationModelConfigInput | null) => void
  updateModelConfig: (
    threadId: string,
    input: ConversationModelConfigInput,
  ) => Promise<{ ok: true } | { ok: false; message: string }>
  welcomeSuggestions: readonly string[]
  /** 正在加载的目标优先，用于标题和侧栏高亮。 */
  selectedThreadId: string | null
  navigation: import('./use-navigation-intent').Navigation | null
  navigationError: import('./use-navigation-intent').NavigationError | null
  retryNavigation: () => void
  dismissNavigationError: () => void
  loadedThreadId: string | null
  page: ConversationMessagesPage
  loading: boolean
  error: string | null
  createInFolder?: (folderId: string) => void
  draftFolderId?: string | null
  failedMoves?: ReadonlyMap<string, string>
  retryMove?: (threadId: string) => Promise<void>
  create: () => void
  ensureDraftThread: (runtimeKey: string) => Promise<string>
  forkingMessageId: (id: string) => string | null
  writeIssues: WriteIssue[]
  dismissIssue: (issue: WriteIssue) => void
  fork: (threadId: string, messageId: string) => Promise<boolean>
  select: (threadId: string) => Promise<boolean>
  rename: (threadId: string, title: string) => Promise<boolean>
  verifyDeletion: (id: string) => Promise<void>
  remove: (threadId: string) => void
  markThreadDirty: (threadId: string) => void
  previewTitle: (threadId: string, message: UIMessage) => void
  applyGeneratedTitle: (threadId: string, title: string) => void
}

type RuntimeFields =
  | 'records'
  | 'activeRuntimeKey'
  | 'runningRuntimeKeys'
  | 'runningThreadIds'
  | 'canStartRun'
export type LiveConversationsValue = Omit<
  ConversationsContextValue,
  RuntimeFields
> & {
  runtimeStore: ReturnType<typeof createRuntimeStore>
}
export const ConversationsContext = createContext<
  LiveConversationsValue | ConversationsContextValue | null
>(null)

const noopSubscribe = () => () => {}
export function useOptionalConversations<T>(
  select: (value: ConversationsContextValue | null) => T,
): T {
  const value = useContext(ConversationsContext)
  const selectStable = useShallow(select)
  const store = value && 'runtimeStore' in value ? value.runtimeStore : null
  const snapshot = () => {
    if (!value || !('runtimeStore' in value)) return selectStable(value)
    const {
      records,
      activeRuntimeKey,
      runningRuntimeKeys,
      runningThreadIds,
      canStartRun,
    } = value.runtimeStore.getState()
    return selectStable({
      ...value,
      records,
      activeRuntimeKey,
      runningRuntimeKeys,
      runningThreadIds,
      canStartRun,
    })
  }
  return useSyncExternalStore(
    store?.subscribe ?? noopSubscribe,
    snapshot,
    snapshot,
  )
}

export function useConversations<T>(
  select: (state: ConversationsContextValue) => T,
): T
export function useConversations(): ConversationsContextValue
export function useConversations<T>(
  select?: (state: ConversationsContextValue) => T,
) {
  return useOptionalConversations(value => {
    if (!value) throw new Error('ConversationsProvider is missing')
    return select ? select(value) : value
  })
}

// Consumers of navigation and commands don't need a runtime subscription.
export function useConversationState(): Omit<
  ConversationsContextValue,
  RuntimeFields
> {
  const value = useContext(ConversationsContext)
  if (!value) throw new Error('ConversationsProvider is missing')
  return value
}
