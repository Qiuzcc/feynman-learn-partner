'use client'

import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router'

import {
  CONVERSATION_MESSAGES_PAGE_SIZE,
  createConversation,
  deleteConversation,
  ensureAutoTitle,
  getConversationMessages,
  listConversations,
  renameConversation,
  type Conversation,
  type ConversationMessagesPage,
} from '@/lib/api'
import {
  getOrCreateResourceId,
  getSelectedThreadId,
  setSelectedThreadId,
} from '@/lib/identity'

export type ConversationsContextValue = {
  resourceId: string | null
  conversations: Conversation[]
  /** 消息已经就绪的会话；URL 表达"想看哪个"，这里表达"内容是哪个"。 */
  loadedThreadId: string | null
  page: ConversationMessagesPage
  loading: boolean
  pending: boolean
  error: string | null
  create: () => void
  select: (threadId: string) => void
  rename: (threadId: string, title: string) => Promise<boolean>
  remove: (threadId: string) => void
  registerRuntime: (runtime: AssistantRuntime | null) => void
  autoTitle: (threadId: string, messages: UIMessage[]) => Promise<void>
}

export const ConversationsContext =
  createContext<ConversationsContextValue | null>(null)

const DEFAULT_SETTLE_TIMEOUT_MS = 5_000

const subscribe = () => () => {}
const getClientResourceId = () => getOrCreateResourceId()
const getServerResourceId = () => null

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function firstUserText(messages: UIMessage[]): string | null {
  for (const message of messages) {
    if (message.role !== 'user') continue
    const text = message.parts
      .filter(part => part.type === 'text')
      .map(part => part.text)
      .join('')
      .trim()
    if (text) return text
  }
  return null
}

export function ConversationsProvider({
  children,
  settleTimeoutMs = DEFAULT_SETTLE_TIMEOUT_MS,
}: {
  children: ReactNode
  settleTimeoutMs?: number
}) {
  const navigate = useNavigate()
  const resourceId = useSyncExternalStore(
    subscribe,
    getClientResourceId,
    getServerResourceId,
  )
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loadedThreadId, setLoadedThreadId] = useState<string | null>(null)
  const [page, setPage] = useState<ConversationMessagesPage>({
    messages: [],
    hasMore: false,
    nextCursor: null,
  })
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const runtimeRef = useRef<AssistantRuntime | null>(null)
  const pendingRef = useRef(false)
  const initialLoadRef = useRef<Promise<void> | null>(null)
  const titleRequestedRef = useRef(new Set<string>())
  const manualTitleRef = useRef(new Set<string>())

  const stopAndSettle = useCallback(async (): Promise<boolean> => {
    const runtime = runtimeRef.current
    runtimeRef.current = null
    if (!runtime || !runtime.thread.getState().isRunning) return false

    return new Promise<boolean>(resolve => {
      let finished = false
      let unsubscribe = () => {}
      const finish = (timedOut: boolean) => {
        if (finished) return
        finished = true
        clearTimeout(timeout)
        unsubscribe()
        resolve(timedOut)
      }
      const timeout = setTimeout(() => finish(true), settleTimeoutMs)

      unsubscribe = runtime.thread.subscribe(() => {
        if (!runtime.thread.getState().isRunning) finish(false)
      })
      if (!runtime.thread.getState().isRunning) {
        finish(false)
        return
      }
      runtime.thread.cancelRun()
    })
  }, [settleTimeoutMs])

  const runTransition = useCallback(
    async (operation: () => Promise<void>) => {
      if (!resourceId || pendingRef.current) return
      pendingRef.current = true
      setPending(true)
      setError(null)

      try {
        const timedOut = await stopAndSettle()
        if (timedOut) {
          setError('Generation did not stop in time; continuing the transition')
        }
        await operation()
      } catch (cause) {
        setError(errorMessage(cause))
      } finally {
        pendingRef.current = false
        setPending(false)
      }
    },
    [resourceId, stopAndSettle],
  )

  const applyConversation = useCallback(
    (conversation: Conversation, nextPage: ConversationMessagesPage) => {
      setConversations(current => {
        const exists = current.some(item => item.id === conversation.id)
        return exists
          ? current.map(item =>
              item.id === conversation.id ? conversation : item,
            )
          : [conversation, ...current]
      })
      setPage(nextPage)
      setLoadedThreadId(conversation.id)
      setSelectedThreadId(conversation.id)
    },
    [],
  )

  useEffect(() => {
    if (!resourceId) return
    let active = true

    const load =
      initialLoadRef.current ??
      (async () => {
        let available = await listConversations(resourceId)
        const storedId = getSelectedThreadId()
        let nextId =
          storedId &&
          available.some(conversation => conversation.id === storedId)
            ? storedId
            : (available[0]?.id ?? null)

        if (!nextId) {
          const created = await createConversation(resourceId)
          available = [created]
          nextId = created.id
        }

        const history = await getConversationMessages(resourceId, nextId, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
        })
        setConversations(available)
        setPage(history)
        setLoadedThreadId(nextId)
        setSelectedThreadId(nextId)
        navigate(`/chat/${nextId}`, { replace: true })
      })()

    initialLoadRef.current = load
    void load
      .catch(cause => {
        if (active) setError(errorMessage(cause))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [navigate, resourceId])

  const select = useCallback(
    (threadId: string) => {
      if (threadId === loadedThreadId) return
      void runTransition(async () => {
        if (!resourceId) return
        const history = await getConversationMessages(resourceId, threadId, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
        })
        const conversation = conversations.find(item => item.id === threadId)
        if (!conversation)
          throw new Error('Conversation is no longer available')
        applyConversation(conversation, history)
        navigate(`/chat/${threadId}`)
      })
    },
    [
      applyConversation,
      conversations,
      loadedThreadId,
      navigate,
      resourceId,
      runTransition,
    ],
  )

  const create = useCallback(() => {
    void runTransition(async () => {
      if (!resourceId) return
      const created = await createConversation(resourceId)
      applyConversation(created, {
        messages: [],
        hasMore: false,
        nextCursor: null,
      })
      navigate(`/chat/${created.id}`)
    })
  }, [applyConversation, navigate, resourceId, runTransition])

  const remove = useCallback(
    (threadId: string) => {
      void runTransition(async () => {
        if (!resourceId) return
        await deleteConversation(resourceId, threadId)
        let remaining = await listConversations(resourceId)

        if (remaining.length === 0) {
          remaining = [await createConversation(resourceId)]
        }

        const next =
          remaining.find(conversation => conversation.id === loadedThreadId) ??
          remaining[0]
        if (!next) throw new Error('No conversation is available')

        const history = await getConversationMessages(resourceId, next.id, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
        })
        setConversations(remaining)
        setPage(history)
        setLoadedThreadId(next.id)
        setSelectedThreadId(next.id)
        navigate(`/chat/${next.id}`)
      })
    },
    [loadedThreadId, navigate, resourceId, runTransition],
  )

  const rename = useCallback(
    async (threadId: string, title: string): Promise<boolean> => {
      if (!resourceId) return false
      setError(null)
      try {
        const renamed = await renameConversation(resourceId, threadId, title)
        manualTitleRef.current.add(threadId)
        setConversations(current =>
          current.map(item => (item.id === threadId ? renamed : item)),
        )
        return true
      } catch (cause) {
        setError(errorMessage(cause))
        return false
      }
    },
    [resourceId],
  )

  const autoTitle = useCallback(
    async (threadId: string, messages: UIMessage[]) => {
      if (!resourceId || !threadId) return
      if (
        titleRequestedRef.current.has(threadId) ||
        manualTitleRef.current.has(threadId)
      ) {
        return
      }

      const text = firstUserText(messages)
      if (!text) return
      titleRequestedRef.current.add(threadId)

      try {
        const titled = await ensureAutoTitle(resourceId, threadId, text)
        setConversations(current =>
          current.map(item => (item.id === threadId ? titled : item)),
        )
      } catch (cause) {
        titleRequestedRef.current.delete(threadId)
        setError(errorMessage(cause))
      }
    },
    [resourceId],
  )

  const registerRuntime = useCallback((runtime: AssistantRuntime | null) => {
    runtimeRef.current = runtime
  }, [])

  const value = useMemo<ConversationsContextValue>(
    () => ({
      resourceId,
      conversations,
      loadedThreadId,
      page,
      loading,
      pending,
      error,
      create,
      select,
      rename,
      remove,
      registerRuntime,
      autoTitle,
    }),
    [
      autoTitle,
      conversations,
      create,
      error,
      loadedThreadId,
      loading,
      page,
      pending,
      registerRuntime,
      remove,
      rename,
      resourceId,
      select,
    ],
  )

  return (
    <ConversationsContext.Provider value={value}>
      {children}
    </ConversationsContext.Provider>
  )
}

export function useConversations(): ConversationsContextValue {
  const value = useContext(ConversationsContext)
  if (!value) throw new Error('ConversationsProvider is missing')
  return value
}
