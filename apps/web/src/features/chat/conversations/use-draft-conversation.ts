import { useCallback, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'

import type { ConversationModelConfigInput } from '@/lib/http/rpc-types'

import { ConversationApiError } from '@/lib/http/request'
import { createConversation } from '@/features/chat/conversations/api'

import { writePosition } from '@/lib/storage/workspace-storage'

import { DRAFT_THREAD_ID } from './conversations-context'
import type {
  ConversationControls,
  DraftControls,
} from './conversation-controls'
const DRAFT_PATH = `/chat/${DRAFT_THREAD_ID}`

export function useDraftConversation({
  scope,
  pathname,
  loadedThreadId,
  setLoadedThreadId,
  setPage,
  clearDirty,
  registry,
  list,
}: ConversationControls): DraftControls {
  const navigate = useNavigate()
  const { setConversations, upsert, refresh } = list
  const {
    activateRuntime,
    getRuntimeForThread,
    updateRuntimeThread,
    isRuntimeActive,
  } = registry
  const [draftModelConfig, setDraftModelConfig] =
    useState<ConversationModelConfigInput | null>(null)
  const draftCreationRef = useRef(new Map<string, Promise<string>>())
  const draftSequenceRef = useRef(0)

  /** 草稿态只需要 URL 指向草稿路由；不在该路由时才导航，避免重复 push。 */
  const openDraftPath = useCallback(
    (replace: boolean) => {
      if (pathname === DRAFT_PATH) return
      navigate({
        to: '/chat/$threadId',
        params: { threadId: DRAFT_THREAD_ID },
        replace,
      })
    },
    [navigate, pathname],
  )

  const openDraft = useCallback(
    (replace = false) => {
      if (scope.signal.aborted) return
      // 草稿已就绪：不重置内容，只把 URL 补回草稿路由。
      // 从设置/知识库等其它路由点「新建会话」时，草稿内容可能还在，也必须能回到对话页。
      if (loadedThreadId === DRAFT_THREAD_ID) {
        openDraftPath(replace)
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
      clearDirty(DRAFT_THREAD_ID)
      openDraftPath(replace)
    },
    [
      activateRuntime,
      loadedThreadId,
      openDraftPath,
      scope,
      clearDirty,
      setPage,
      setConversations,
      setLoadedThreadId,
    ],
  )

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
      if (scope.signal.aborted) throw new Error('Resource is not ready')

      const creation = (async () => {
        const created = await createConversation(
          scope,
          draftModelConfig ?? undefined,
        )
        scope.signal.throwIfAborted()
        setDraftModelConfig(null)
        updateRuntimeThread(runtimeKey, created.id)
        upsert(created)
        clearDirty(created.id)
        if (isRuntimeActive(runtimeKey)) {
          setPage({ messages: [], hasMore: false, nextCursor: null })
          setLoadedThreadId(created.id)
          writePosition(scope, 'thread', created.id)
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
      } catch (error) {
        const rejected =
          error instanceof ConversationApiError &&
          (error.status < 500 || error.issue)
        if (scope.kind === 'anonymous' && !scope.signal.aborted && !rejected)
          void refresh().catch(() => {})
        throw error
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
      scope,
      draftModelConfig,
      updateRuntimeThread,
      upsert,
      refresh,
      clearDirty,
      setPage,
      setLoadedThreadId,
    ],
  )

  const create = useCallback(() => {
    openDraft()
  }, [openDraft])

  return {
    draftModelConfig,
    setDraftModelConfig,
    openDraft,
    create,
    ensureDraftThread,
  }
}
