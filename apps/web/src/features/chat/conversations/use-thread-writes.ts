import { useCallback } from 'react'
import { useMutation, useMutationState } from '@tanstack/react-query'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import type { ConversationControls } from './conversation-controls'
import type { useConversationNavigation } from './use-conversation-navigation'
import { clearPositionIfMatches } from '@/lib/storage/workspace-storage'
import { getConversation, deleteConversation, forkConversation } from './api'
import { ConversationApiError } from '@/lib/http/request'
import { errorMessage } from './conversation-error'
import { runExclusive } from './organization-writes'

type WriteNavigation = Pick<
  ReturnType<typeof useConversationNavigation>,
  'sequence' | 'offerFork' | 'onRemoved' | 'beforeDelete'
>
type Fork = { id: string; messageId: string; sequence: number }
const forkKey = ['chat', 'message', 'fork'] as const

// Keep response payloads out of MutationCache, including on failed writes.
function writeError(error: unknown) {
  if (
    error instanceof ConversationApiError &&
    error.status === 409 &&
    error.message === 'Conversation has an active knowledge run'
  )
    return new Error('请先完成或取消该会话的知识文档任务')
  return new Error(errorMessage(error))
}

class UnconfirmedFork extends Error {}

function forkError(error: unknown): never {
  if (
    error instanceof TypeError ||
    (error instanceof ConversationApiError &&
      error.status >= 500 &&
      !error.code)
  )
    throw new UnconfirmedFork('分支创建结果未确认，请核对会话列表')
  throw writeError(error)
}

export function useThreadWrites(
  {
    scope,
    list,
    issue,
    isGenerating,
    registry,
    clearDirty,
  }: ConversationControls,
  { offerFork, sequence, onRemoved, beforeDelete }: WriteNavigation,
  isSavingModel: (id: string) => boolean,
  stopAndSettle: (key: string) => Promise<boolean>,
  clearFailedMove: (id: string) => void,
) {
  const client = getWorkspaceQueryClient(scope)
  const { sidebar, upsert } = list
  const { mutateAsync: createFork } = useMutation(
    {
      mutationKey: forkKey,
      mutationFn: async (input: Fork) => {
        const { id, messageId } = input
        scope.signal.throwIfAborted()
        const result = await forkConversation(scope, id, messageId).catch(
          forkError,
        )
        scope.signal.throwIfAborted()
        const { conversation } = result
        if (sidebar.snapshot().mode === 'paged') {
          sidebar.applyRow({ conversation, pinnedAt: null, folderId: null })
          sidebar.invalidate([null])
        } else upsert(conversation)
        offerFork(id, input.sequence, result)
        return { id: conversation.id }
      },
    },
    client,
  )
  const forks = useMutationState(
    {
      filters: { mutationKey: forkKey, status: 'pending' },
      select: m => m.state.variables as Fork,
    },
    client,
  )
  const forkingMessageId = useCallback(
    (id: string) => forks.find(f => f.id === id)?.messageId ?? null,
    [forks],
  )
  const fork = useCallback(
    async (id: string, messageId: string) => {
      if (scope.signal.aborted || isGenerating(id)) return false
      const input = { id, messageId, sequence: sequence() }
      try {
        if (isSavingModel(id)) throw Error('模型设置保存中，请稍后重试')
        await runExclusive(
          scope,
          'thread',
          id,
          'fork:' + messageId,
          async () => {
            issue({ id, operation: 'fork', messageId, message: '' })
            await createFork(input)
          },
        )
        return !scope.signal.aborted
      } catch (error) {
        if (scope.signal.aborted) return false
        if (error instanceof UnconfirmedFork)
          void sidebar.reconcile().catch(() => {})
        issue({
          id,
          operation: 'fork',
          messageId,
          message: errorMessage(error),
        })
        return false
      }
    },
    [scope, issue, isGenerating, isSavingModel, sequence, createFork, sidebar],
  )
  const forget = useCallback(
    (id: string) => {
      if (scope.signal.aborted || sidebar.isDeleted(id)) return
      const target = registry.getRuntimeForThread(id)
      sidebar.removeRow(id)
      clearPositionIfMatches(scope, 'thread', id)
      clearDirty(id)
      clearFailedMove(id)
      if (target) registry.detachRuntime(target.runtimeKey)
      onRemoved(id)
    },
    [scope, registry, sidebar, clearDirty, clearFailedMove, onRemoved],
  )

  const checkResult = useCallback(
    async (id: string) => {
      try {
        const row = await getConversation(scope, id)
        if (row?.id !== id) throw Error('Invalid conversation')
        issue({ id, operation: 'delete', message: '会话仍然存在，删除未完成' })
      } catch (error) {
        if (scope.signal.aborted) return
        if (
          error instanceof ConversationApiError &&
          [403, 404].includes(error.status)
        ) {
          forget(id)
          if (error.status === 403)
            issue({ id, operation: 'delete', message: '无权访问此会话' })
          return
        }
        issue({
          id,
          operation: 'delete',
          message: '删除结果未确认',
          action: 'verify-delete',
        })
      }
    },
    [scope, issue, forget],
  )
  const verifyDeletion = useCallback(
    async (id: string) => {
      if (scope.signal.aborted || sidebar.isDeleted(id)) return
      try {
        await runExclusive(scope, 'thread', id, 'verify-delete', async () => {
          issue({ id, operation: 'delete', message: '' })
          await checkResult(id)
        })
      } catch (error) {
        issue({
          id,
          operation: 'delete',
          message: errorMessage(error),
          action: 'verify-delete',
        })
      }
    },
    [scope, sidebar, issue, checkResult],
  )
  const { mutateAsync: destroy } = useMutation(
    {
      mutationKey: ['chat', 'thread', 'delete'],
      mutationFn: async ({ id }: { id: string }) => {
        scope.signal.throwIfAborted()
        const resume = beforeDelete(id)
        try {
          const target = registry.getRuntimeForThread(id)
          if (target && (await stopAndSettle(target.runtimeKey)))
            throw Error('停止生成超时，未删除会话')
          scope.signal.throwIfAborted()
          try {
            await deleteConversation(scope, id)
          } catch (error) {
            scope.signal.throwIfAborted()
            if (error instanceof ConversationApiError) {
              if (error.status === 404) {
                forget(id)
                return
              }
              if (error.status < 500 && error.status !== 408)
                throw writeError(error)
            }
            await checkResult(id)
            return
          }
          forget(id)
        } finally {
          resume?.()
        }
      },
    },
    client,
  )
  const deleting = useMutationState(
    {
      filters: { mutationKey: ['chat', 'thread', 'delete'], status: 'pending' },
      select: m => (m.state.variables as { id: string }).id,
    },
    client,
  )
  const isDeleting = useCallback(
    (id: string) => deleting.includes(id),
    [deleting],
  )
  const remove = useCallback(
    (id: string) => {
      if (scope.signal.aborted || sidebar.isDeleted(id)) return
      if (isSavingModel(id)) {
        issue({
          operation: 'delete',
          id,
          message: '模型设置保存中，请稍后重试',
        })
        return
      }
      void runExclusive(scope, 'thread', id, 'delete', async () => {
        issue({ id, operation: 'delete', message: '' })
        await destroy({ id })
      }).catch(error => {
        if (scope.signal.aborted) return
        issue({ id, operation: 'delete', message: errorMessage(error) })
      })
    },
    [scope, sidebar, isSavingModel, issue, destroy],
  )
  return { fork, forkingMessageId, isDeleting, verifyDeletion, remove }
}
