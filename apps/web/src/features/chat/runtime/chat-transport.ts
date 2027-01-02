import {
  ConversationApiError,
  readRequestId,
  throwApiError,
} from '@/lib/http/request'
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
      const response = await send(input, init).catch((error: unknown) => {
        if (
          scope.signal.aborted ||
          init?.signal?.aborted ||
          !(error instanceof TypeError)
        )
          throw error
        throw new TypeError('网络连接异常，请检查网络后重试', { cause: error })
      })
      record?.(readRequestId(response), response.status)
      if (response.ok) return response
      try {
        return await throwApiError(response, scope.signal)
      } catch (error) {
        if (
          !(error instanceof ConversationApiError) ||
          scope.kind === 'anonymous'
        )
          throw error
        const messages: Record<number, string> = {
          401: '登录状态已失效，请重新登录',
          403: '没有权限访问此会话',
          404: '会话或模型不可用，请检查后重试',
          408: '请求超时，请稍后重试',
          413: '消息内容过长，请缩短后重试',
          429: '请求过于频繁，请稍后再试',
          504: '请求超时，请稍后重试',
        }
        error.message =
          messages[error.status] ??
          (error.status >= 500
            ? '回复生成失败，服务暂时不可用，请稍后重试'
            : '回复生成失败，请检查消息和模型设置后重试')
        throw error
      }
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
