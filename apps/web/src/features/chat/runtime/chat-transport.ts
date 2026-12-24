import { readRequestId, throwApiError } from '@/lib/http/request'
import { AssistantChatTransport } from '@assistant-ui/ai-sdk'
import type { UIMessage } from 'ai'

import type { Scope } from '@/lib/workspace'
import { workspaceFetch } from '@/lib/http/workspace-fetch'

type ChatTransportOptions = {
  scope: Scope
  threadId: string
  fetchImpl?: typeof fetch
  beginAttempt?: (
    signal?: AbortSignal | null,
  ) => (id: string | undefined, status: number) => void
  beforeSend?: () => Promise<string>
  onDraftRejected?: (message: UIMessage) => void
  onUserMessage?: (threadId: string, message: UIMessage) => void
  getReplaceFromMessageId?: () => string | null
  takeDisableSearch?: () => boolean
  onEditStart?: () => void
}

export function createChatTransport({
  scope,
  threadId,
  fetchImpl,
  beginAttempt,
  beforeSend,
  onDraftRejected,
  onUserMessage,
  getReplaceFromMessageId,
  takeDisableSearch,
  onEditStart,
}: ChatTransportOptions) {
  const send = workspaceFetch(scope, fetchImpl)
  let activeThreadId = threadId
  return new AssistantChatTransport({
    api: `${scope.origin}/chat/personalAssistant`,
    fetch: async (input, init) => {
      const record = beginAttempt?.(init?.signal)
      const response = await send(input, init)
      record?.(readRequestId(response), response.status)
      if (scope.kind === 'anonymous' && !response.ok)
        return throwApiError(response, scope.signal)
      return response
    },
    async prepareSendMessagesRequest({ messages, trigger }) {
      const offline = takeDisableSearch?.()
      scope.signal.throwIfAborted()
      const replaceFromMessageId = getReplaceFromMessageId?.()
      const latestMessage = messages.at(-1)
      if (!latestMessage) throw new Error('Cannot send an empty conversation')
      if (beforeSend && activeThreadId === threadId) {
        try {
          activeThreadId = await beforeSend()
        } catch (error) {
          if (!scope.signal.aborted && latestMessage.role === 'user')
            onDraftRejected?.(latestMessage)
          throw error
        }
        scope.signal.throwIfAborted()
      }
      const metadata = latestMessage.metadata as
        Record<string, unknown> | undefined
      const existingCreatedAt = metadata?.createdAt
      const newestMessage =
        latestMessage.role === 'user'
          ? {
              ...latestMessage,
              metadata: {
                ...metadata,
                createdAt:
                  typeof existingCreatedAt === 'string' &&
                  !Number.isNaN(Date.parse(existingCreatedAt))
                    ? existingCreatedAt
                    : new Date().toISOString(),
              },
            }
          : latestMessage
      if (newestMessage.role === 'user') {
        onUserMessage?.(activeThreadId, newestMessage)
      }

      if (replaceFromMessageId) onEditStart?.()
      return {
        body: {
          messages: [newestMessage],
          ...(offline ? { disableSearch: true } : {}),
          ...(scope.kind === 'anonymous' &&
          (offline || trigger === 'regenerate-message')
            ? { regenerate: true }
            : {}),
          memory: { thread: activeThreadId },
          ...(replaceFromMessageId ? { replaceFromMessageId } : {}),
        },
      }
    },
  })
}
