import { useMutation } from '@tanstack/react-query'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { runExclusive } from './organization-writes'
import { useState, useCallback, useRef } from 'react'
import { useNavigate } from '@tanstack/react-router'

import type { ConversationModelConfigInput } from '@/lib/http/rpc-types'

import {
  CONVERSATION_MESSAGES_PAGE_SIZE,
  deleteConversation,
  forkConversation,
  getConversationMessages,
  renameConversation,
  updateConversationModelConfig,
} from '@/features/chat/conversations/api'

import { writePosition } from '@/lib/storage/workspace-storage'

import type {
  ConversationControls,
  DraftControls,
} from './conversation-controls'
import type { useConversationNavigation } from './use-conversation-navigation'
import { type ConversationsContextValue as CV } from './conversations-context'
import { parseChatThreadId } from './conversation-path'
import { errorMessage } from './conversation-error'

export function useConversationActions(
  {
    scope,
    pathname,
    loadedThreadId,
    setLoadedThreadId,
    clearDirty,
    registry,
    list,
    setError,
    runTransition,
  }: ConversationControls,
  openDraft: DraftControls['openDraft'],
  applyConversation: ReturnType<
    typeof useConversationNavigation
  >['applyConversation'],
  stopAndSettle: (key: string) => Promise<boolean>,
): Pick<
  CV,
  'lastDeletedThreadId' | 'remove' | 'fork' | 'rename' | 'updateModelConfig'
> {
  const [lastDeletedThreadId, setLastDeletedThreadId] = useState<string | null>(
    null,
  )
  const {
    sidebar: { reconcile, removeRow, snapshot, invalidate },
    resolveConversation,
  } = list
  const reordered = useCallback(
    (id: string) => {
      const row = snapshot().byId.get(id)
      if (!row?.pinnedAt) invalidate([row?.folderId ?? null])
    },
    [invalidate, snapshot],
  )
  const navigate = useNavigate()
  const { detachRuntime, getRuntimeForThread, setActiveRuntimeKey } = registry
  const { setConversations, nextTitleRevision, isCurrentTitleRevision } = list
  const modelConfigRevisionRef = useRef(new Map<string, number>())
  const modelConfigQueueRef = useRef(new Map<string, Promise<unknown>>())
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
        reordered(result.conversation.id)
        navigate({
          to: '/chat/$threadId',
          params: { threadId: result.conversation.id },
        })
      }),
    [applyConversation, navigate, scope, runTransition, reordered],
  )

  const remove = useCallback(
    (threadId: string) => {
      void runTransition(() =>
        runExclusive(scope, 'thread', threadId, 'delete', async () => {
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
          clearDirty(threadId)
          removeRow(threadId)
          setLastDeletedThreadId(threadId)
          const remaining = await reconcile()
          if (scope.signal.aborted) return

          const onChatRoute = parseChatThreadId(pathname) !== null
          if (threadId !== loadedThreadId) return
          if (!remaining.latestThreadId) return openDraft()
          const next = await resolveConversation(remaining.latestThreadId)
          if (!next) return openDraft()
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
        }),
      )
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
      reconcile,
      removeRow,
      resolveConversation,
      clearDirty,
      setLoadedThreadId,
      setError,
    ],
  )

  const { mutateAsync: writeTitle } = useMutation(
    {
      mutationKey: ['chat', 'thread', 'rename'],
      mutationFn: ({
        id,
        title,
      }: {
        id: string
        title: string
        revision: number
      }) => {
        scope.signal.throwIfAborted()
        return renameConversation(scope, id, title)
      },
      onSuccess: ({ title, titleKind, updatedAt }, { id, revision }) => {
        if (scope.signal.aborted || !isCurrentTitleRevision(id, revision))
          return
        setConversations(current =>
          current.map(item =>
            item.id === id ? { ...item, title, titleKind, updatedAt } : item,
          ),
        )
        reordered(id)
      },
    },
    getWorkspaceQueryClient(scope),
  )
  const rename = useCallback(
    async (id: string, title: string): Promise<boolean> => {
      if (scope.signal.aborted) return false
      setError(null)
      try {
        await runExclusive(scope, 'thread', id, 'rename:' + title, () =>
          writeTitle({ id, title, revision: nextTitleRevision(id) }),
        )
        return !scope.signal.aborted
      } catch (cause) {
        if (!scope.signal.aborted) setError(errorMessage(cause))
        return false
      }
    },
    [scope, setError, writeTitle, nextTitleRevision],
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
                reordered(threadId)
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
    [scope, setConversations, reordered],
  )

  return { fork, remove, rename, updateModelConfig, lastDeletedThreadId }
}
