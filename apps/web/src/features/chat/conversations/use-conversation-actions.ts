import { useMutation } from '@tanstack/react-query'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { blocksGeneration, runExclusive } from './organization-writes'
import { useCallback, useRef } from 'react'

import type { ConversationModelConfigInput } from '@/lib/http/rpc-types'

import {
  renameConversation,
  updateConversationModelConfig,
} from '@/features/chat/conversations/api'

import type { ConversationControls } from './conversation-controls'
import { type ConversationsContextValue as CV } from './conversations-context'

import { errorMessage } from './conversation-error'

export function useConversationActions({
  scope,
  list,
  issue,
}: ConversationControls): Pick<CV, 'rename' | 'updateModelConfig'> & {
  isSavingModel: (id: string) => boolean
} {
  const { snapshot, invalidate } = list.sidebar
  const reordered = useCallback(
    (id: string) => {
      const row = snapshot().byId.get(id)
      if (!row?.pinnedAt) invalidate([row?.folderId ?? null])
    },
    [invalidate, snapshot],
  )
  const { setConversations, nextTitleRevision, isCurrentTitleRevision } = list
  const modelConfigRevisionRef = useRef(new Map<string, number>())
  const modelConfigQueueRef = useRef(new Map<string, Promise<unknown>>())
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
      issue({ id, operation: 'rename', message: '' })
      try {
        await runExclusive(scope, 'thread', id, 'rename:' + title, () =>
          writeTitle({ id, title, revision: nextTitleRevision(id) }),
        )
        return !scope.signal.aborted
      } catch (cause) {
        if (!scope.signal.aborted)
          issue({ id, operation: 'rename', message: errorMessage(cause) })
        return false
      }
    },
    [scope, issue, writeTitle, nextTitleRevision],
  )
  const updateModelConfig = useCallback(
    async (
      threadId: string,
      input: ConversationModelConfigInput,
    ): Promise<{ ok: true } | { ok: false; message: string }> => {
      if (scope.signal.aborted)
        return { ok: false, message: 'Resource is not ready' }
      if (blocksGeneration(scope, threadId))
        return { ok: false, message: '会话操作进行中，请稍后重试' }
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

  const isSavingModel = useCallback(
    (id: string) => modelConfigQueueRef.current.has(id),
    [],
  )
  return {
    isSavingModel,

    rename,
    updateModelConfig,
  }
}
