import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'

import type {
  ConversationDTO,
  ConversationMessagesPage,
} from '@/lib/http/rpc-types'

import {
  CONVERSATION_MESSAGES_PAGE_SIZE,
  getConversationMessages,
} from '@/features/chat/conversations/api'

import type { Scope } from '@/lib/workspace'
import { readPosition, writePosition } from '@/lib/storage/workspace-storage'
import { ConversationApiError } from '@/lib/http/request'

import { errorMessage } from './conversation-error'
import { parseChatThreadId } from './conversation-path'
import type {
  ConversationControls,
  DraftControls,
} from './conversation-controls'
import { DRAFT_THREAD_ID } from './conversations-context'
async function loadReadableHistory(scope: Scope, threadId: string) {
  try {
    return await getConversationMessages(scope, threadId, {
      limit: CONVERSATION_MESSAGES_PAGE_SIZE,
    })
  } catch (cause) {
    if (
      cause instanceof ConversationApiError &&
      [403, 404].includes(cause.status)
    ) {
      return null
    }
    throw cause
  }
}

export function useConversationNavigation(
  {
    scope,
    pathname,
    loadedThreadId,
    pending,
    setPage,
    setLoadedThreadId,
    clearDirty,
    isDirty,
    registry,
    list,
    runTransition,
    setError,
  }: ConversationControls,
  openDraft: DraftControls['openDraft'],
) {
  const navigate = useNavigate()
  const { activateRuntime, getRuntimeForThread, setActiveRuntimeKey } = registry
  const { upsert, refresh, resolveConversation } = list
  const [loading, setLoading] = useState(true)
  const initialLoadRef = useRef<Promise<void> | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const applyConversation = useCallback(
    (
      conversation: ConversationDTO,
      nextPage: ConversationMessagesPage,
      runtimeKey = conversation.id,
    ) => {
      scope.signal.throwIfAborted()
      upsert(conversation)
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
      writePosition(scope, 'thread', conversation.id)
      clearDirty(conversation.id)
    },
    [activateRuntime, scope, upsert, setLoadedThreadId, setPage, clearDirty],
  )

  useEffect(() => {
    if (scope.signal.aborted) return
    let active = true

    const load =
      initialLoadRef.current ??
      (async () => {
        const urlId = parseChatThreadId(pathname)
        const stored = readPosition(scope, 'thread')
        const available = await refresh().catch(async error => {
          if (!urlId && !stored) throw error
          if (urlId === DRAFT_THREAD_ID) return null
          const id = urlId ?? stored
          if (!id || !(await resolveConversation(id))) throw error
          return null
        })
        if (scope.signal.aborted) return

        // 知识库 / 设置路由只需要侧边栏列表，不解析会话、不加载消息。
        if (urlId === null && pathname !== '/') return
        if (urlId === DRAFT_THREAD_ID) return openDraft(true)
        let target: ConversationDTO | null = null
        for (const id of new Set([urlId, stored, available?.latestThreadId])) {
          if (!id) continue
          target = await resolveConversation(id)
          if (target) break
        }
        if (!target) return openDraft(true)
        const history = await loadReadableHistory(scope, target.id)
        if (scope.signal.aborted) return
        if (history === null) return openDraft(true)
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
        if (!active || scope.signal.aborted) return
        setLoadFailed(true)
        setError(errorMessage(cause))
      })
      .finally(() => {
        if (active && !scope.signal.aborted) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [
    applyConversation,
    resolveConversation,
    attempt,
    setError,
    refresh,
    navigate,
    openDraft,
    pathname,
    scope,
  ])

  const select = useCallback(
    async (threadId: string): Promise<boolean> => {
      if (scope.signal.aborted) return false
      const existing = getRuntimeForThread(threadId)
      if (existing) {
        setActiveRuntimeKey(existing.runtimeKey)
        setLoadedThreadId(threadId)
        writePosition(scope, 'thread', threadId)
        if (pathname !== `/chat/${threadId}`)
          navigate({ to: '/chat/$threadId', params: { threadId } })
        return true
      }

      if (threadId === loadedThreadId && !isDirty(threadId)) {
        if (pathname !== `/chat/${threadId}`)
          navigate({ to: '/chat/$threadId', params: { threadId } })
        return true
      }

      return runTransition(async () => {
        const conversation = await resolveConversation(threadId)
        if (!conversation) return openDraft(true)
        const history = await loadReadableHistory(scope, threadId)
        if (history === null) return openDraft(true)
        applyConversation(conversation, history)
        if (pathname !== `/chat/${threadId}`)
          navigate({ to: '/chat/$threadId', params: { threadId } })
      })
    },
    [
      applyConversation,
      resolveConversation,
      getRuntimeForThread,
      loadedThreadId,
      navigate,
      openDraft,
      pathname,
      scope,
      runTransition,
      setActiveRuntimeKey,
      isDirty,
      setLoadedThreadId,
    ],
  )

  // URL 表达"想看哪个会话"；与已就绪的会话不一致时补齐加载。
  //
  // 只在 pathname 真的变了才动：select 先写 loadedThreadId 再 navigate，navigate 延迟提交期间
  // 会出现「内容已切到 B、URL 还是 A」的中间态，那不是用户意图，不能反向切回。
  const lastPathnameRef = useRef(pathname)

  useEffect(() => {
    if (pathname === lastPathnameRef.current) return
    if (loading || loadFailed || pending || scope.signal.aborted) return
    lastPathnameRef.current = pathname

    const urlId = parseChatThreadId(pathname)
    if (urlId === null || urlId === loadedThreadId) return
    if (urlId === DRAFT_THREAD_ID) {
      // URL 是草稿路由的外部状态，需要同步清空当前会话内容。
      openDraft()
      return
    }

    void select(urlId).then(ok => {
      // 外部 URL 变化引发的加载失败：replace 回已就绪的会话，避免 URL 与内容永久错位。
      if (!ok && !scope.signal.aborted) {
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
    loadedThreadId,
    loading,
    loadFailed,
    navigate,
    openDraft,
    pathname,
    pending,
    scope,
    select,
  ])

  function retry() {
    initialLoadRef.current = null
    setError(null)
    setLoading(true)
    setLoadFailed(false)
    setAttempt(value => value + 1)
  }
  return { select, applyConversation, loading, loadFailed, retry }
}
