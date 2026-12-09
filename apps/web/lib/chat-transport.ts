import { AssistantChatTransport } from '@assistant-ui/ai-sdk'

import { CHAT_ENDPOINT } from './config'

type ChatTransportOptions = {
  resourceId: string
  threadId: string
  fetchImpl?: typeof fetch
}

export function createChatTransport({
  resourceId,
  threadId,
  fetchImpl,
}: ChatTransportOptions) {
  return new AssistantChatTransport({
    api: CHAT_ENDPOINT,
    ...(fetchImpl === undefined ? {} : { fetch: fetchImpl }),
    prepareSendMessagesRequest({ messages }) {
      const newestMessage = messages.at(-1)
      if (!newestMessage) throw new Error('Cannot send an empty conversation')

      return {
        body: {
          messages: [newestMessage],
          memory: { resource: resourceId, thread: threadId },
        },
      }
    },
  })
}
