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
      const newestMessage = messages.at(-1)
      if (!newestMessage) throw new Error('Cannot send an empty conversation')
      if (beforeSend && activeThreadId === threadId) {
        activeThreadId = await beforeSend()
      }
      if (newestMessage.role === 'user') {
        newestMessage.metadata = {
          ...(newestMessage.metadata as Record<string, unknown> | undefined),
          createdAt: new Date().toISOString(),
        }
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
