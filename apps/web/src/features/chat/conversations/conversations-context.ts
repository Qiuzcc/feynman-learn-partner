import type { UIMessage } from 'ai'
import { createContext, useContext } from 'react'

import type {
  ConversationDTO,
  ConversationMessagesPage,
  ConversationModelConfigInput,
} from '@/lib/http/rpc-types'

import type { ChatRuntimeRegistry } from './chat-runtime-registry'

export const DRAFT_THREAD_ID = 'new'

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
  lastDeletedThreadId?: string | null
  conversations: ConversationDTO[]
  draftModelConfig: ConversationModelConfigInput | null
  setDraftModelConfig: (input: ConversationModelConfigInput | null) => void
  updateModelConfig: (
    threadId: string,
    input: ConversationModelConfigInput,
  ) => Promise<{ ok: true } | { ok: false; message: string }>
  welcomeSuggestions: readonly string[]
  /** 消息已经就绪的会话；URL 表达"想看哪个"，这里表达"内容是哪个"。 */
  loadedThreadId: string | null
  page: ConversationMessagesPage
  loading: boolean
  pending: boolean
  error: string | null
  createInFolder?: (folderId: string) => void
  draftFolderId?: string | null
  failedMoves?: ReadonlyMap<string, string>
  retryMove?: (threadId: string) => Promise<void>
  create: () => void
  ensureDraftThread: (runtimeKey: string) => Promise<string>
  fork: (threadId: string, messageId: string) => Promise<boolean>
  select: (threadId: string) => Promise<boolean>
  rename: (threadId: string, title: string) => Promise<boolean>
  remove: (threadId: string) => void
  markThreadDirty: (threadId: string) => void
  previewTitle: (threadId: string, message: UIMessage) => void
  applyGeneratedTitle: (threadId: string, title: string) => void
}

export const ConversationsContext =
  createContext<ConversationsContextValue | null>(null)

export function useConversations(): ConversationsContextValue {
  const value = useContext(ConversationsContext)
  if (!value) throw new Error('ConversationsProvider is missing')
  return value
}
