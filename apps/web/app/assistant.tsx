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
import { renderableMessages } from '@/lib/renderable-messages'

export type AssistantProps = {
  resourceId: string
  threadId: string
  initialMessages: UIMessage[]
  initialPage: HistoryPage
  onFinish?: NonNullable<ChatInit<UIMessage>['onFinish']>
  onRuntimeReady?: (runtime: AssistantRuntime) => void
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
