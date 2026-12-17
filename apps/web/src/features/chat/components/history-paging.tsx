import type { Scope } from '@/lib/workspace'
import { useAISDKChat } from '@assistant-ui/ai-sdk'
import type { UIMessage } from 'ai'
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import {
  CONVERSATION_MESSAGES_PAGE_SIZE,
  getConversationMessages,
} from '@/features/chat/conversations/api'
import { renderableMessages } from '@/features/chat/messages/renderable-messages'

export type HistoryPage = { hasMore: boolean; nextCursor: string | null }

export type HistoryPagingContextValue = {
  hasEarlier: boolean
  isLoadingEarlier: boolean
  error: string | null
  loadEarlier: () => void
  retryEarlier: () => void
}

type HistoryPagingProviderProps = {
  scope: Scope
  threadId: string
  initialPage: HistoryPage
  children: ReactNode
}

const HistoryPagingContext = createContext<HistoryPagingContextValue | null>(
  null,
)

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function HistoryPagingProvider({
  scope,
  threadId,
  initialPage,
  children,
}: HistoryPagingProviderProps) {
  const chat = useAISDKChat<UIMessage>()
  const [hasEarlier, setHasEarlier] = useState(initialPage.hasMore)
  const [cursor, setCursor] = useState(initialPage.nextCursor)
  const [isLoadingEarlier, setIsLoadingEarlier] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loadingRef = useRef(false)

  const loadEarlier = useCallback(() => {
    if (!hasEarlier || cursor === null || loadingRef.current) return
    if (!chat || chat.status === 'streaming' || chat.status === 'submitted') {
      return
    }

    loadingRef.current = true
    setIsLoadingEarlier(true)
    setError(null)

    void (async () => {
      try {
        const page = await getConversationMessages(scope, threadId, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
          before: cursor,
        })
        if (scope.signal.aborted) return
        chat.setMessages(current => {
          const existing = new Set(current.map(item => item.id))
          return [
            ...renderableMessages(page.messages).filter(
              item => !existing.has(item.id),
            ),
            ...current,
          ]
        })
        setHasEarlier(page.hasMore)
        setCursor(page.nextCursor)
      } catch (cause) {
        if (!scope.signal.aborted) setError(errorMessage(cause))
      } finally {
        loadingRef.current = false
        if (!scope.signal.aborted) setIsLoadingEarlier(false)
      }
    })()
  }, [chat, cursor, hasEarlier, scope, threadId])

  const retryEarlier = useCallback(() => {
    if (loadingRef.current) return
    setError(null)
    loadEarlier()
  }, [loadEarlier])

  const value = useMemo(
    () => ({ hasEarlier, isLoadingEarlier, error, loadEarlier, retryEarlier }),
    [error, hasEarlier, isLoadingEarlier, loadEarlier, retryEarlier],
  )

  return (
    <HistoryPagingContext.Provider value={value}>
      {children}
    </HistoryPagingContext.Provider>
  )
}

export function useHistoryPaging(): HistoryPagingContextValue {
  const context = useContext(HistoryPagingContext)
  if (!context) {
    throw new Error(
      'useHistoryPaging must be used inside HistoryPagingProvider',
    )
  }
  return context
}
