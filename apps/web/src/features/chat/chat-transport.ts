import { AssistantChatTransport } from '@assistant-ui/ai-sdk'
import type { UIMessage } from 'ai'

import { CHAT_ENDPOINT } from '@/lib/config'

type ChatTransportOptions = {
  resourceId: string
  threadId: string
  fetchImpl?: typeof fetch
  beforeSend?: () => Promise<string>
  onUserMessage?: (threadId: string, message: UIMessage) => void
}

export function createChatTransport({
  resourceId,
  threadId,
  fetchImpl,
  beforeSend,
  onUserMessage,
}: ChatTransportOptions) {
  let activeThreadId = threadId
  return new AssistantChatTransport({
    api: CHAT_ENDPOINT,
    ...(fetchImpl === undefined ? {} : { fetch: fetchImpl }),
    async prepareSendMessagesRequest({ messages }) {
      const latestMessage = messages.at(-1)
      if (!latestMessage) throw new Error('Cannot send an empty conversation')
      if (beforeSend && activeThreadId === threadId) {
        activeThreadId = await beforeSend()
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

      return {
        body: {
          messages: [newestMessage],
          memory: { resource: resourceId, thread: activeThreadId },
        },
      }
    },
  })
}
