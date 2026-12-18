import { AssistantChatTransport } from '@assistant-ui/ai-sdk'
import type { UIMessage } from 'ai'

import type { Scope } from '@/lib/workspace'
import { workspaceFetch } from '@/lib/http/workspace-fetch'

type ChatTransportOptions = {
  scope: Scope
  threadId: string
  fetchImpl?: typeof fetch
  beforeSend?: () => Promise<string>
  onUserMessage?: (threadId: string, message: UIMessage) => void
  getReplaceFromMessageId?: () => string | null
  onEditStart?: () => void
}

export function createChatTransport({
  scope,
  threadId,
  fetchImpl,
  beforeSend,
  onUserMessage,
  getReplaceFromMessageId,
  onEditStart,
}: ChatTransportOptions) {
  let activeThreadId = threadId
  return new AssistantChatTransport({
    api: `${scope.origin}/chat/personalAssistant`,
    fetch: workspaceFetch(scope, fetchImpl),
    async prepareSendMessagesRequest({ messages }) {
      scope.signal.throwIfAborted()
      const replaceFromMessageId = getReplaceFromMessageId?.()
      const latestMessage = messages.at(-1)
      if (!latestMessage) throw new Error('Cannot send an empty conversation')
      if (beforeSend && activeThreadId === threadId) {
        activeThreadId = await beforeSend()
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
          memory: { thread: activeThreadId },
          ...(replaceFromMessageId ? { replaceFromMessageId } : {}),
        },
      }
    },
  })
}
