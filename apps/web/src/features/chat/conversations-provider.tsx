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
import { useLocation, useNavigate } from '@tanstack/react-router'

import type {
  ConversationDTO,
  ConversationMessagesPage,
  ConversationModelConfigInput,
} from '@feynman-learn-partner/contracts'
import { getConversationTitlePreview } from '@feynman-learn-partner/contracts'
import {
  CONVERSATION_MESSAGES_PAGE_SIZE,
  createConversation,
  deleteConversation,
  forkConversation,
  getConversationMessages,
  getWelcomeSuggestions,
  listConversations,
  renameConversation,
  updateConversationModelConfig,
} from '@/features/chat/api'
import {
  useChatRuntimeRegistry,
  type ChatRuntimeRegistry,
} from './chat-runtime-registry'
import {
  getOrCreateResourceId,
  getSelectedThreadId,
  setSelectedThreadId,
} from '@/lib/identity'

export const DRAFT_THREAD_ID = 'new'

export type ConversationsContextValue = ChatRuntimeRegistry & {
  resourceId: string | null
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

const DEFAULT_SETTLE_TIMEOUT_MS = 5_000

const subscribe = () => () => {}
const getClientResourceId = () => getOrCreateResourceId()
const getServerResourceId = () => null

const DRAFT_PATH = `/chat/${DRAFT_THREAD_ID}`

const CHAT_PATH_PATTERN = /^\/chat\/(.+)$/

/** `/chat/<id>` → `<id>`；其它路径返回 null。 */
function parseChatThreadId(pathname: string): string | null {
  return CHAT_PATH_PATTERN.exec(pathname)?.[1] ?? null
}

/**
 * 历史实现不解码 pathname（memory 与 hash 都返回原始编码），而 Router 对
 * params 编码一次。这里解码一次还原 id，解码失败（如裸 `%`）退回原值。
 */
function decodePathname(pathname: string): string {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function firstUserText(message: UIMessage): string | null {
  if (message.role !== 'user') return null
  const text = message.parts
    .filter(part => part.type === 'text')
    .map(part => part.text)
    .join('')
    .trim()
  return text || null
}

export function ConversationsProvider({
  children,
  settleTimeoutMs = DEFAULT_SETTLE_TIMEOUT_MS,
}: {
  children: ReactNode
  settleTimeoutMs?: number
}) {
  const navigate = useNavigate()
  const { pathname: rawPathname } = useLocation()
  // 与 parseChatThreadId 及“已在目标 URL”比较共用解码后的 pathname，
  // 避免编码过的 id 与原始 id 比较失败导致重复 push。
  const pathname = useMemo(() => decodePathname(rawPathname), [rawPathname])
  const resourceId = useSyncExternalStore(
    subscribe,
    getClientResourceId,
    getServerResourceId,
  )
  const [conversations, setConversations] = useState<ConversationDTO[]>([])
  const [draftModelConfig, setDraftModelConfig] =
    useState<ConversationModelConfigInput | null>(null)
  const [welcomeSuggestions, setWelcomeSuggestions] = useState<
    readonly string[]
  >([])
  const [loadedThreadId, setLoadedThreadId] = useState<string | null>(null)
  const [page, setPage] = useState<ConversationMessagesPage>({
    messages: [],
    hasMore: false,
    nextCursor: null,
  })
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!resourceId) return
    const controller = new AbortController()
    void getWelcomeSuggestions(resourceId, { signal: controller.signal })
      .then(result => {
        if (!controller.signal.aborted) setWelcomeSuggestions(result)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [resourceId])

  const registry = useChatRuntimeRegistry()
  const {
    records,
    activateRuntime,
    setActiveRuntimeKey,
    updateRuntimeThread,
    detachRuntime,
    detachAll,
    getRuntimeForThread,
    isRuntimeActive,
  } = registry
  const dirtyThreadIdsRef = useRef(new Set<string>())
  const pendingRef = useRef(false)
  const initialLoadRef = useRef<Promise<void> | null>(null)
  const titleRevisionRef = useRef(new Map<string, number>())
  const modelConfigRevisionRef = useRef(new Map<string, number>())
  const modelConfigQueueRef = useRef(new Map<string, Promise<unknown>>())
  const draftCreationRef = useRef(new Map<string, Promise<string>>())
  const draftSequenceRef = useRef(0)

  const stopAndSettle = useCallback(
    async (runtimeKey: string): Promise<boolean> => {
      const runtime = records.find(
        record => record.runtimeKey === runtimeKey,
      )?.runtime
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
    },
    [records, settleTimeoutMs],
  )

  const runTransition = useCallback(
    async (operation: () => Promise<void>): Promise<boolean> => {
      if (!resourceId || pendingRef.current) return false
      pendingRef.current = true
      setPending(true)
      setError(null)

      try {
        await operation()
        return true
      } catch (cause) {
        setError(errorMessage(cause))
        return false
      } finally {
        pendingRef.current = false
        setPending(false)
      }
    },
    [resourceId],
  )

  const applyConversation = useCallback(
    (
      conversation: ConversationDTO,
      nextPage: ConversationMessagesPage,
      runtimeKey = conversation.id,
    ) => {
      setConversations(current => {
        const exists = current.some(item => item.id === conversation.id)
        return exists
          ? current.map(item =>
              item.id === conversation.id ? conversation : item,
            )
          : [conversation, ...current]
      })
      activateRuntime({
        runtimeKey,
        threadId: conversation.id,
        runtime: null,
        isRunning: false,
        initialMessages: nextPage.messages,
        initialPage: {
          hasMore: nextPage.hasMore,
          nextCursor: nextPage.nextCursor,
        },
      })
      setPage(nextPage)
      setLoadedThreadId(conversation.id)
      setSelectedThreadId(conversation.id)
      dirtyThreadIdsRef.current.delete(conversation.id)
    },
    [activateRuntime],
  )

  /** 草稿态只需要 URL 指向草稿路由；不在该路由时才导航，避免重复 push。 */
  const openDraftPath = useCallback(() => {
    if (pathname === DRAFT_PATH) return
    navigate({ to: '/chat/$threadId', params: { threadId: DRAFT_THREAD_ID } })
  }, [navigate, pathname])

  const openDraft = useCallback(() => {
    // 草稿已就绪：不重置内容，只把 URL 补回草稿路由。
    // 从设置/知识库等其它路由点「新建会话」时，草稿内容可能还在，也必须能回到对话页。
    if (loadedThreadId === DRAFT_THREAD_ID) {
      openDraftPath()
      return
    }
    const runtimeKey = `draft:${++draftSequenceRef.current}`
    setDraftModelConfig(null)
    setConversations(current =>
      current.filter(conversation => conversation.id !== DRAFT_THREAD_ID),
    )
    activateRuntime({
      runtimeKey,
      threadId: DRAFT_THREAD_ID,
      runtime: null,
      isRunning: false,
      initialMessages: [],
      initialPage: { hasMore: false, nextCursor: null },
    })
    setPage({ messages: [], hasMore: false, nextCursor: null })
    setLoadedThreadId(DRAFT_THREAD_ID)
    setSelectedThreadId(null)
    dirtyThreadIdsRef.current.delete(DRAFT_THREAD_ID)
    openDraftPath()
  }, [activateRuntime, loadedThreadId, openDraftPath])

  const ensureDraftThread = useCallback(
    async (runtimeKey: string): Promise<string> => {
      const activeRecord = getRuntimeForThread(loadedThreadId ?? '')
      if (
        activeRecord?.runtimeKey === runtimeKey &&
        activeRecord.threadId !== DRAFT_THREAD_ID
      ) {
        return activeRecord.threadId
      }
      const existing = draftCreationRef.current.get(runtimeKey)
      if (existing) return existing
      if (!resourceId) throw new Error('Resource is not ready')

      const creation = (async () => {
        const created = await createConversation(
          resourceId,
          draftModelConfig ?? undefined,
        )
        setDraftModelConfig(null)
        updateRuntimeThread(runtimeKey, created.id)
        setConversations(current => {
          const exists = current.some(item => item.id === created.id)
          return exists
            ? current.map(item => (item.id === created.id ? created : item))
            : [created, ...current]
        })
        dirtyThreadIdsRef.current.delete(created.id)
        if (isRuntimeActive(runtimeKey)) {
          setPage({ messages: [], hasMore: false, nextCursor: null })
          setLoadedThreadId(created.id)
          setSelectedThreadId(created.id)
          navigate({
            to: '/chat/$threadId',
            params: { threadId: created.id },
            replace: true,
          })
        }
        return created.id
      })()
      draftCreationRef.current.set(runtimeKey, creation)
      try {
        return await creation
      } finally {
        if (draftCreationRef.current.get(runtimeKey) === creation) {
          draftCreationRef.current.delete(runtimeKey)
        }
      }
    },
    [
      getRuntimeForThread,
      isRuntimeActive,
      loadedThreadId,
      navigate,
      resourceId,
      draftModelConfig,
      updateRuntimeThread,
    ],
  )

  useEffect(() => {
    if (!resourceId) return
    let active = true

    const load =
      initialLoadRef.current ??
      (async () => {
        const available = await listConversations(resourceId)
        setConversations(available)

        // 知识库 / 设置路由只需要侧边栏列表，不解析会话、不加载消息。
        const urlId = parseChatThreadId(pathname)
        if (urlId === null && pathname !== '/') return
        if (urlId === DRAFT_THREAD_ID || available.length === 0) {
          openDraft()
          return
        }

        const storedId = getSelectedThreadId()
        const target =
          (urlId === null
            ? undefined
            : available.find(conversation => conversation.id === urlId)) ??
          (storedId === null
            ? undefined
            : available.find(conversation => conversation.id === storedId)) ??
          available[0]
        if (!target) throw new Error('No conversation is available')

        const history = await getConversationMessages(resourceId, target.id, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
        })
        applyConversation(target, history)
        navigate({
          to: '/chat/$threadId',
          params: { threadId: target.id },
          replace: true,
        })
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
  }, [applyConversation, navigate, openDraft, pathname, resourceId])

  const select = useCallback(
    async (threadId: string): Promise<boolean> => {
      const existing = getRuntimeForThread(threadId)
      if (existing) {
        setActiveRuntimeKey(existing.runtimeKey)
        setLoadedThreadId(threadId)
        setSelectedThreadId(threadId)
        if (pathname !== `/chat/${threadId}`)
          navigate({ to: '/chat/$threadId', params: { threadId } })
        return true
      }

      if (threadId === loadedThreadId) {
        if (dirtyThreadIdsRef.current.has(threadId) && resourceId) {
          return runTransition(async () => {
            const history = await getConversationMessages(
              resourceId,
              threadId,
              { limit: CONVERSATION_MESSAGES_PAGE_SIZE },
            )
            const conversation = conversations.find(
              item => item.id === threadId,
            )
            if (!conversation)
              throw new Error('Conversation is no longer available')
            applyConversation(conversation, history)
            if (pathname !== `/chat/${threadId}`)
              navigate({ to: '/chat/$threadId', params: { threadId } })
          })
        }
        if (pathname !== `/chat/${threadId}`)
          navigate({ to: '/chat/$threadId', params: { threadId } })
        return true
      }

      return runTransition(async () => {
        if (!resourceId) return
        const history = await getConversationMessages(resourceId, threadId, {
          limit: CONVERSATION_MESSAGES_PAGE_SIZE,
        })
        const conversation = conversations.find(item => item.id === threadId)
        if (!conversation)
          throw new Error('Conversation is no longer available')
        applyConversation(conversation, history)
        navigate({ to: '/chat/$threadId', params: { threadId } })
      })
    },
    [
      applyConversation,
      conversations,
      getRuntimeForThread,
      loadedThreadId,
      navigate,
      pathname,
      resourceId,
      runTransition,
      setActiveRuntimeKey,
    ],
  )

  const fork = useCallback(
    (threadId: string, messageId: string): Promise<boolean> =>
      runTransition(async () => {
        if (!resourceId) return
        const result = await forkConversation(resourceId, threadId, messageId)
        applyConversation(result.conversation, {
          messages: result.messages,
          hasMore: false,
          nextCursor: null,
        })
        navigate({
          to: '/chat/$threadId',
          params: { threadId: result.conversation.id },
        })
      }),
    [applyConversation, navigate, resourceId, runTransition],
  )

  // URL 表达"想看哪个会话"；与已就绪的会话不一致时补齐加载。
  //
  // 只在 pathname 真的变了才动：select 先写 loadedThreadId 再 navigate，navigate 延迟提交期间
  // 会出现「内容已切到 B、URL 还是 A」的中间态，那不是用户意图，不能反向切回。
  const lastPathnameRef = useRef(pathname)

  useEffect(() => {
    if (pathname === lastPathnameRef.current) return
    if (loading || pending || !resourceId) return
    lastPathnameRef.current = pathname

    const urlId = parseChatThreadId(pathname)
    if (urlId === null || urlId === loadedThreadId) return
    if (urlId === DRAFT_THREAD_ID) {
      // URL 是草稿路由的外部状态，需要同步清空当前会话内容。
      // eslint-disable-next-line react-hooks/set-state-in-effect
      openDraft()
      return
    }

    if (!conversations.some(conversation => conversation.id === urlId)) {
      if (loadedThreadId) {
        navigate({
          to: '/chat/$threadId',
          params: { threadId: loadedThreadId },
          replace: true,
        })
      } else if (conversations[0]) {
        select(conversations[0].id)
      } else {
        navigate({ to: '/', replace: true })
      }
      return
    }

    void select(urlId).then(ok => {
      // 外部 URL 变化引发的加载失败：replace 回已就绪的会话，避免 URL 与内容永久错位。
      if (!ok) {
        navigate(
          loadedThreadId
            ? {
                to: '/chat/$threadId',
                params: { threadId: loadedThreadId },
                replace: true,
              }
            : { to: '/', replace: true },
        )
      }
    })
  }, [
    conversations,
    loadedThreadId,
    loading,
    navigate,
    openDraft,
    pathname,
    pending,
    resourceId,
    select,
  ])

  const create = useCallback(() => {
    openDraft()
  }, [openDraft])

  const remove = useCallback(
    (threadId: string) => {
      void runTransition(async () => {
        if (!resourceId) return
        const target = getRuntimeForThread(threadId)
        if (target) {
          const timedOut = await stopAndSettle(target.runtimeKey)
          if (timedOut) {
            setError(
              'Generation did not stop in time; conversation was not deleted',
            )
            return
          }
        }
        await deleteConversation(resourceId, threadId)
        if (target) detachRuntime(target.runtimeKey)
        dirtyThreadIdsRef.current.delete(threadId)
        const remaining = await listConversations(resourceId)
        setConversations(remaining)

        const onChatRoute = parseChatThreadId(pathname) !== null
        // 知识库 / 设置页删除非当前会话：只更新列表，不重拉消息、不把用户拽回对话路由。
        if (!onChatRoute && threadId !== loadedThreadId) return
        if (loadedThreadId === DRAFT_THREAD_ID && threadId !== loadedThreadId) {
          return
        }

        if (remaining.length === 0) {
          openDraft()
          return
        }

        const next =
          remaining.find(conversation => conversation.id === loadedThreadId) ??
          remaining[0]
        if (!next) throw new Error('No conversation is available')
        const nextRuntime = getRuntimeForThread(next.id)
        if (nextRuntime) {
          setActiveRuntimeKey(nextRuntime.runtimeKey)
          setLoadedThreadId(next.id)
          setSelectedThreadId(next.id)
        } else {
          const history = await getConversationMessages(resourceId, next.id, {
            limit: CONVERSATION_MESSAGES_PAGE_SIZE,
          })
          applyConversation(next, history)
        }
        if (onChatRoute)
          navigate({ to: '/chat/$threadId', params: { threadId: next.id } })
      })
    },
    [
      applyConversation,
      detachRuntime,
      loadedThreadId,
      navigate,
      openDraft,
      getRuntimeForThread,
      pathname,
      resourceId,
      runTransition,
      setActiveRuntimeKey,
      stopAndSettle,
    ],
  )

  const rename = useCallback(
    async (threadId: string, title: string): Promise<boolean> => {
      if (!resourceId) return false
      setError(null)
      const revision = (titleRevisionRef.current.get(threadId) ?? 0) + 1
      titleRevisionRef.current.set(threadId, revision)
      try {
        const renamed = await renameConversation(resourceId, threadId, title)
        if (titleRevisionRef.current.get(threadId) !== revision) return true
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

  const updateModelConfig = useCallback(
    async (
      threadId: string,
      input: ConversationModelConfigInput,
    ): Promise<{ ok: true } | { ok: false; message: string }> => {
      if (!resourceId) return { ok: false, message: 'Resource is not ready' }
      const revision = (modelConfigRevisionRef.current.get(threadId) ?? 0) + 1
      modelConfigRevisionRef.current.set(threadId, revision)
      const previous = modelConfigQueueRef.current.get(threadId) ?? Promise.resolve()
      const operation: Promise<{ ok: true } | { ok: false; message: string }> = previous.catch(() => undefined).then(async () => {
        try {
          const updated = await updateConversationModelConfig(resourceId, threadId, input)
          if (modelConfigRevisionRef.current.get(threadId) === revision) {
            setConversations(current =>
              current.map(item => item.id === threadId ? updated : item),
            )
          }
          return { ok: true }
        } catch (cause) {
          return { ok: false, message: errorMessage(cause) }
        }
      })
      modelConfigQueueRef.current.set(threadId, operation)
      try {
        return await operation
      } finally {
        if (modelConfigQueueRef.current.get(threadId) === operation) {
          modelConfigQueueRef.current.delete(threadId)
        }
      }
    },
    [resourceId],
  )

  const previewTitle = useCallback((threadId: string, message: UIMessage) => {
    const text = firstUserText(message)
    if (!text) return
    const title = getConversationTitlePreview(text)
    if (!title) return

    setConversations(current =>
      current.map(item =>
        item.id === threadId && item.titleKind === 'none'
          ? { ...item, title, titleKind: 'preview' }
          : item,
      ),
    )
  }, [])

  const applyGeneratedTitle = useCallback((threadId: string, title: string) => {
    if (!title) return
    titleRevisionRef.current.set(
      threadId,
      (titleRevisionRef.current.get(threadId) ?? 0) + 1,
    )
    setConversations(current =>
      current.map(item =>
        item.id === threadId
          ? { ...item, title, titleKind: 'generated' }
          : item,
      ),
    )
  }, [])

  const markThreadDirty = useCallback((threadId: string) => {
    dirtyThreadIdsRef.current.add(threadId)
  }, [])

  useEffect(() => () => detachAll(), [detachAll])

  const value = useMemo<ConversationsContextValue>(
    () => ({
      ...registry,
      resourceId,
      conversations,
      draftModelConfig,
      setDraftModelConfig,
      updateModelConfig,
      welcomeSuggestions,
      loadedThreadId,
      page,
      loading,
      pending,
      error,
      create,
      ensureDraftThread,
      fork,
      select,
      rename,
      remove,
      markThreadDirty,
      previewTitle,
      applyGeneratedTitle,
    }),
    [
      applyGeneratedTitle,
      conversations,
      create,
      draftModelConfig,
      ensureDraftThread,
      error,
      fork,
      loadedThreadId,
      loading,
      markThreadDirty,
      page,
      pending,
      previewTitle,
      registry,
      remove,
      rename,
      resourceId,
      select,
      updateModelConfig,
      welcomeSuggestions,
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
