'use client'

import { AssistantRuntimeProvider } from '@assistant-ui/react'
import type { AssistantRuntime } from '@assistant-ui/react'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import type { ChatInit, UIMessage } from 'ai'
import { useEffect, useMemo } from 'react'

import { Thread } from '@/components/assistant-ui/elements/thread.aui'
import {
  HistoryPagingProvider,
  type HistoryPage,
} from '@/components/chat/history-paging'
import { createChatTransport } from '@/lib/chat-transport'

export type AssistantProps = {
  resourceId: string
  threadId: string
  initialMessages: UIMessage[]
  initialPage: HistoryPage
  onFinish?: NonNullable<ChatInit<UIMessage>['onFinish']>
  onRuntimeReady?: (runtime: AssistantRuntime) => void
}

function persistedErrorText(part: unknown): string | null {
  if (
    typeof part !== 'object' ||
    part === null ||
    !('type' in part) ||
    part.type !== 'error' ||
    !('error' in part) ||
    typeof part.error !== 'object' ||
    part.error === null ||
    !('message' in part.error) ||
    typeof part.error.message !== 'string'
  ) {
    return null
  }
  return `Error: ${part.error.message}`
}

function renderableMessages(messages: UIMessage[]): UIMessage[] {
  return messages.map(message => {
    if (!message.parts.some(part => persistedErrorText(part))) return message
    return {
      ...message,
      parts: message.parts.map(part => {
        const errorText = persistedErrorText(part)
        return errorText === null
          ? part
          : ({ type: 'text', text: errorText } as UIMessage['parts'][number])
      }),
    }
  })
}

export const Assistant = ({
  resourceId,
  threadId,
  initialMessages,
  initialPage,
  onFinish,
  onRuntimeReady,
}: AssistantProps) => {
  const transport = useMemo(
    () => createChatTransport({ resourceId, threadId }),
    [resourceId, threadId],
  )
  const messages = useMemo(
    () => renderableMessages(initialMessages),
    [initialMessages],
  )
  const runtime = useChatRuntime({
    id: threadId,
    messages,
    transport,
    onFinish,
  })

  useEffect(() => {
    onRuntimeReady?.(runtime)
  }, [onRuntimeReady, runtime])

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <HistoryPagingProvider
        resourceId={resourceId}
        threadId={threadId}
        initialPage={initialPage}
      >
        <div className="h-dvh min-w-0 flex-1">
          <Thread />
        </div>
      </HistoryPagingProvider>
    </AssistantRuntimeProvider>
  )
}
