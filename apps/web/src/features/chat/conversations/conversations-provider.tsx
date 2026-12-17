import { errorMessage } from './conversation-error'
import { decodePathname, parseChatThreadId } from './conversation-path'
import { useConversationNavigation } from './use-conversation-navigation'
import type { ConversationControls } from './conversation-controls'
import { useDraftConversation } from './use-draft-conversation'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from '@tanstack/react-router'

import type {
  ConversationMessagesPage,
  ConversationModelConfigInput,
} from '@feynman-learn-partner/contracts'

import {
  CONVERSATION_MESSAGES_PAGE_SIZE,
  deleteConversation,
  forkConversation,
  getConversationMessages,
  renameConversation,
  updateConversationModelConfig,
} from '@/features/chat/conversations/api'
import { useChatRuntimeRegistry } from '../runtime/chat-runtime-registry'

import { writePosition } from '@/lib/workspace-storage'

import { Button } from '@/components/ui/button'

import {
  ConversationsContext,
  DRAFT_THREAD_ID,
  type ConversationsContextValue,
} from './conversations-context'
import { useConversationList } from './use-conversation-list'
const DEFAULT_SETTLE_TIMEOUT_MS = 5_000

export function ConversationsProvider({
  children,
  skipSuggestions = false,
  settleTimeoutMs = DEFAULT_SETTLE_TIMEOUT_MS,
}: {
  children: ReactNode
  skipSuggestions?: boolean
  settleTimeoutMs?: number
}) {
  const scope = useWorkspaceScope()
  const navigate = useNavigate()
  const { pathname: rawPathname } = useLocation()
  // 与 parseChatThreadId 及“已在目标 URL”比较共用解码后的 pathname，
  // 避免编码过的 id 与原始 id 比较失败导致重复 push。
  const pathname = useMemo(() => decodePathname(rawPathname), [rawPathname])

  const list = useConversationList(scope, skipSuggestions)
  const {
    conversations,
    setConversations,
    welcomeSuggestions,
    refresh,

    nextTitleRevision,
    isCurrentTitleRevision,
    previewTitle,
    applyGeneratedTitle,
  } = list
  const [loadedThreadId, setLoadedThreadId] = useState<string | null>(null)
  const [page, setPage] = useState<ConversationMessagesPage>({
    messages: [],
    hasMore: false,
    nextCursor: null,
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const registry = useChatRuntimeRegistry(scope.signal)
  const {
    records,

    setActiveRuntimeKey,

    detachRuntime,
    getRuntimeForThread,
  } = registry
  const dirtyThreadIdsRef = useRef(new Set<string>())
  const pendingRef = useRef(false)
  const modelConfigRevisionRef = useRef(new Map<string, number>())
  const modelConfigQueueRef = useRef(new Map<string, Promise<unknown>>())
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
      if (scope.signal.aborted || pendingRef.current) return false
      pendingRef.current = true
      setPending(true)
      setError(null)

      try {
        await operation()
        return !scope.signal.aborted
      } catch (cause) {
        if (!scope.signal.aborted) setError(errorMessage(cause))
        return false
      } finally {
        pendingRef.current = false
        if (!scope.signal.aborted) setPending(false)
      }
    },
    [scope],
  )

  const clearDirty = useCallback((id: string) => {
    dirtyThreadIdsRef.current.delete(id)
  }, [])
  const isDirty = useCallback(
    (id: string) => dirtyThreadIdsRef.current.has(id),
    [],
  )
  const controls: ConversationControls = {
    scope,
    pathname,
    pending,
    loadedThreadId,
    setLoadedThreadId,
    setPage,
    clearDirty,
    isDirty,
    registry,
    list,
    runTransition,
    setError,
  }
  const {
    draftModelConfig,
    setDraftModelConfig,
    create,
    ensureDraftThread,
    openDraft,
  } = useDraftConversation(controls)
  const { select, applyConversation, loading, loadFailed, retry } =
    useConversationNavigation(controls, openDraft)
  const fork = useCallback(
    (threadId: string, messageId: string): Promise<boolean> =>
      runTransition(async () => {
        if (scope.signal.aborted) return
        const result = await forkConversation(scope, threadId, messageId)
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
    [applyConversation, navigate, scope, runTransition],
  )

  const remove = useCallback(
    (threadId: string) => {
      void runTransition(async () => {
        if (scope.signal.aborted) return
        const target = getRuntimeForThread(threadId)
        if (target) {
          const timedOut = await stopAndSettle(target.runtimeKey)
          if (scope.signal.aborted) return
          if (timedOut) {
            setError(
              'Generation did not stop in time; conversation was not deleted',
            )
            return
          }
        }
        await deleteConversation(scope, threadId)
        if (scope.signal.aborted) return
        if (target) detachRuntime(target.runtimeKey)
        dirtyThreadIdsRef.current.delete(threadId)
        const remaining = await refresh()
        if (scope.signal.aborted) return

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
          writePosition(scope, 'thread', next.id)
        } else {
          const history = await getConversationMessages(scope, next.id, {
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
      scope,
      runTransition,
      setActiveRuntimeKey,
      stopAndSettle,
      refresh,
    ],
  )

  const rename = useCallback(
    async (threadId: string, title: string): Promise<boolean> => {
      if (scope.signal.aborted) return false
      setError(null)
      const revision = nextTitleRevision(threadId)
      try {
        const renamed = await renameConversation(scope, threadId, title)
        if (scope.signal.aborted) return false
        if (!isCurrentTitleRevision(threadId, revision)) return true
        setConversations(current =>
          current.map(item => (item.id === threadId ? renamed : item)),
        )
        return true
      } catch (cause) {
        if (!scope.signal.aborted) setError(errorMessage(cause))
        return false
      }
    },
    [scope, setConversations, nextTitleRevision, isCurrentTitleRevision],
  )
  const updateModelConfig = useCallback(
    async (
      threadId: string,
      input: ConversationModelConfigInput,
    ): Promise<{ ok: true } | { ok: false; message: string }> => {
      if (scope.signal.aborted)
        return { ok: false, message: 'Resource is not ready' }
      const revision = (modelConfigRevisionRef.current.get(threadId) ?? 0) + 1
      modelConfigRevisionRef.current.set(threadId, revision)
      const previous =
        modelConfigQueueRef.current.get(threadId) ?? Promise.resolve()
      const operation: Promise<{ ok: true } | { ok: false; message: string }> =
        previous
          .catch(() => undefined)
          .then(async () => {
            try {
              scope.signal.throwIfAborted()
              const updated = await updateConversationModelConfig(
                scope,
                threadId,
                input,
              )
              scope.signal.throwIfAborted()
              if (modelConfigRevisionRef.current.get(threadId) === revision) {
                setConversations(current =>
                  current.map(item => (item.id === threadId ? updated : item)),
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
    [scope],
  )

  const markThreadDirty = useCallback((threadId: string) => {
    dirtyThreadIdsRef.current.add(threadId)
  }, [])

  const value = useMemo<ConversationsContextValue>(
    () => ({
      ...registry,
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
      select,
      updateModelConfig,
      welcomeSuggestions,
    ],
  )

  return (
    <ConversationsContext.Provider value={value}>
      {loadFailed && <Button onClick={retry}>重试加载会话</Button>}
      {children}
    </ConversationsContext.Provider>
  )
}
