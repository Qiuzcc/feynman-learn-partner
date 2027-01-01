import { useCallback } from 'react'
import { useMutation, useMutationState } from '@tanstack/react-query'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import type { ConversationControls } from './conversation-controls'
import type { useConversationNavigation } from './use-conversation-navigation'
import { forkConversation } from './api'
import { ConversationApiError } from '@/lib/http/request'
import { errorMessage } from './conversation-error'
import { runExclusive } from './organization-writes'

type WriteNavigation = Pick<
  ReturnType<typeof useConversationNavigation>,
  'sequence' | 'offerFork'
>
type Fork = { id: string; messageId: string; sequence: number }
const forkKey = ['chat', 'message', 'fork'] as const

export function useThreadWrites(
  { scope, list, issue, isGenerating }: ConversationControls,
  { offerFork, sequence }: WriteNavigation,
  isSavingModel: (id: string) => boolean,
) {
  const client = getWorkspaceQueryClient(scope)
  const { sidebar, upsert } = list
  const { mutateAsync: createFork } = useMutation(
    {
      mutationKey: forkKey,
      mutationFn: async (input: Fork) => {
        const { id, messageId } = input
        scope.signal.throwIfAborted()
        const result = await forkConversation(scope, id, messageId)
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
        const uncertain =
          error instanceof TypeError ||
          (error instanceof ConversationApiError &&
            error.status >= 500 &&
            !error.code)
        if (uncertain) void sidebar.reconcile().catch(() => {})
        issue({
          id,
          operation: 'fork',
          messageId,
          message: uncertain
            ? '分支创建结果未确认，请核对会话列表'
            : errorMessage(error),
        })
        return false
      }
    },
    [scope, issue, isGenerating, isSavingModel, sequence, createFork, sidebar],
  )
  return { fork, forkingMessageId }
}
