'use client'

import {
  AssistantRuntimeProvider,
  useAuiState,
  type AssistantRuntime,
} from '@assistant-ui/react'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import type { ChatInit, UIMessage } from 'ai'
import { useEffect, useMemo, type FC } from 'react'

import { ContextUsageIndicator } from '@/components/assistant-ui/elements/context-usage.aui'
import {
  Thread,
  type ThreadComponents,
} from '@/components/assistant-ui/elements/thread.aui'
import { useOptionalKnowledgeDocContext } from '@/components/chat/knowledge-doc-context'
import { KnowledgeDocExchangeSlot } from '@/components/chat/knowledge-doc-exchange'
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

const ContextUsageSlot: FC<{ resourceId: string; threadId: string }> = ({
  resourceId,
  threadId,
}) => {
  const isRunning = useAuiState(state => state.thread.isRunning)

  return (
    <ContextUsageIndicator
      resourceId={resourceId}
      threadId={threadId}
      isRunning={isRunning}
    />
  )
}

const ThreadWithContextUsage: FC<{
  resourceId: string
  threadId: string
}> = ({ resourceId, threadId }) => {
  // Keep this component type stable across runs: rebuilding it when `isRunning`
  // flips would remount the indicator and drop its open panel and in-flight
  // compaction state. The run subscription lives inside `ContextUsageSlot`.
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  const hasKnowledgeDoc = knowledgeDoc !== null
  const startOrOpen = knowledgeDoc?.startOrOpen

  const components = useMemo<ThreadComponents>(
    () => ({
      ComposerContextUsage: () => (
        <ContextUsageSlot resourceId={resourceId} threadId={threadId} />
      ),
      ...(hasKnowledgeDoc ? { ExchangeTail: KnowledgeDocExchangeSlot } : {}),
    }),
    [resourceId, threadId, hasKnowledgeDoc],
  )

  const onKnowledgeDocCommand = useMemo(
    () =>
      startOrOpen
        ? () => {
            void startOrOpen()
          }
        : undefined,
    [startOrOpen],
  )

  return (
    <Thread
      components={components}
      onKnowledgeDocCommand={onKnowledgeDocCommand}
    />
  )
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
        <div className="h-full min-h-0 min-w-0 flex-1">
          <ThreadWithContextUsage
            resourceId={resourceId}
            threadId={threadId}
          />
        </div>
      </HistoryPagingProvider>
    </AssistantRuntimeProvider>
  )
}
