import { AssistantChatTransport } from '@assistant-ui/ai-sdk'

import { CHAT_ENDPOINT } from '@/lib/config'

type ChatTransportOptions = {
  resourceId: string
  threadId: string
  fetchImpl?: typeof fetch
  beforeSend?: () => Promise<string>
}

export function createChatTransport({
  resourceId,
  threadId,
  fetchImpl,
  beforeSend,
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

      return {
        body: {
          messages: [newestMessage],
          memory: { resource: resourceId, thread: activeThreadId },
        },
      }
    },
  })
}
