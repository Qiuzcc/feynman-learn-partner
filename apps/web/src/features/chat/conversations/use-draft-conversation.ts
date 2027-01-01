import { useCallback, useRef, useState } from 'react'
import { useNavigate, useRouter } from '@tanstack/react-router'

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

export function useDraftConversation(
  {
    scope,
    intent,
    setError,
    pathname,
    loadedThreadId,
    setLoadedThreadId,
    setPage,
    clearDirty,
    registry,
    list,
  }: ConversationControls,
  move: (id: string, folderId: string | null) => Promise<void>,
): DraftControls {
  const [target, setTarget] = useState<{ key: string; folder: string } | null>(
    null,
  )
  const [failedMoves, setFailedMoves] = useState(new Map<string, string>())
  const clearFailedMove = useCallback((id: string) => {
    setFailedMoves(old => {
      if (!old.has(id)) return old
      const next = new Map(old)
      next.delete(id)
      return next
    })
  }, [])
  const assign = useCallback(
    async (id: string, folder: string) => {
      try {
        await move(id, folder)
        if (!scope.signal.aborted) clearFailedMove(id)
      } catch (error) {
        if (scope.signal.aborted) return
        if (error instanceof ConversationApiError && error.status === 404) {
          clearFailedMove(id)
          return
        }
        setFailedMoves(old => new Map(old).set(id, folder))
      }
    },
    [scope, move, clearFailedMove],
  )
  const retryMove = useCallback(
    async (id: string) => {
      const folder = failedMoves.get(id)
      if (folder) await assign(id, folder)
    },
    [failedMoves, assign],
  )
  const navigate = useNavigate()
  const router = useRouter()
  const isDraftRoute = useCallback(
    () => router.state.location.pathname === DRAFT_PATH,
    [router],
  )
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
    (replace = false, folder?: string) => {
      if (scope.signal.aborted) return
      intent.invalidate()
      setError(null)
      // 草稿已就绪：不重置内容，只把 URL 补回草稿路由。
      // 从设置/知识库等其它路由点「新建会话」时，草稿内容可能还在，也必须能回到对话页。
      if (loadedThreadId === DRAFT_THREAD_ID) {
        const key = getRuntimeForThread(DRAFT_THREAD_ID)?.runtimeKey
        setTarget(key && folder ? { key, folder } : null)
        openDraftPath(replace)
        return
      }
      const runtimeKey = `draft:${++draftSequenceRef.current}`
      setTarget(folder ? { key: runtimeKey, folder } : null)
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
      intent,
      setError,
      getRuntimeForThread,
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
        if (isRuntimeActive(runtimeKey)) setDraftModelConfig(null)
        updateRuntimeThread(runtimeKey, created.id)
        upsert(created)
        clearDirty(created.id)
        if (isRuntimeActive(runtimeKey)) {
          setPage({ messages: [], hasMore: false, nextCursor: null })
          setLoadedThreadId(created.id)
          if (!intent.read() && isDraftRoute()) {
            writePosition(scope, 'thread', created.id)
            navigate({
              to: '/chat/$threadId',
              params: { threadId: created.id },
              replace: true,
            })
          }
        }
        if (target?.key === runtimeKey) {
          setTarget(current => (current?.key === runtimeKey ? null : current))
          void assign(created.id, target.folder)
        } else list.sidebar.invalidate([null])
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
      intent,
      isDraftRoute,
      loadedThreadId,
      navigate,
      scope,
      draftModelConfig,
      target,
      assign,
      list.sidebar,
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

  const createInFolder = useCallback(
    (folder: string) => openDraft(false, folder),
    [openDraft],
  )
  return {
    createInFolder,
    draftFolderId: target?.folder ?? null,
    failedMoves,
    clearFailedMove,
    retryMove,
    draftModelConfig,
    setDraftModelConfig,
    openDraft,
    create,
    ensureDraftThread,
  }
}
