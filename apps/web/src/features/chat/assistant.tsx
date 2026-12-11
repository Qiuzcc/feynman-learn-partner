import {
  AssistantRuntimeProvider,
  useAuiState,
  type AssistantRuntime,
} from '@assistant-ui/react'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import type { ChatInit, UIMessage } from 'ai'
import { useEffect, useMemo, useState, type FC } from 'react'

import { ContextUsageIndicator } from '@/features/chat/assistant-ui/elements/context-usage.aui'
import {
  Thread,
  type ThreadComponents,
} from '@/features/chat/assistant-ui/elements/thread.aui'
import { useOptionalKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'
import { KnowledgeDocExchangeSlot } from '@/features/knowledge-doc/knowledge-doc-exchange'
import {
  HistoryPagingProvider,
  type HistoryPage,
} from '@/features/chat/history-paging'
import { createChatTransport } from '@/features/chat/chat-transport'
import { renderableMessages } from '@/features/chat/renderable-messages'

export type AssistantProps = {
  resourceId: string
  threadId: string
  initialMessages: UIMessage[]
  initialPage: HistoryPage
  beforeSend?: () => Promise<string>
  onFinish?: (
    options: Parameters<NonNullable<ChatInit<UIMessage>['onFinish']>>[0],
    threadId: string,
  ) => void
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
  const hasKnowledgeDoc = knowledgeDoc !== null && knowledgeDoc.threadId !== ''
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
  beforeSend,
  onFinish,
  onRuntimeReady,
}: AssistantProps) => {
  const [resolvedThreadId, setResolvedThreadId] = useState(threadId)
  const transport = useMemo(
    () =>
      createChatTransport({
        resourceId,
        threadId,
        beforeSend: beforeSend
          ? async () => {
              const id = await beforeSend()
              setResolvedThreadId(id)
              return id
            }
          : undefined,
      }),
    [resourceId, threadId, beforeSend],
  )
  const messages = useMemo(
    () => renderableMessages(initialMessages),
    [initialMessages],
  )
  const runtime = useChatRuntime({
    id: threadId,
    messages,
    transport,
    onFinish: options => onFinish?.(options, resolvedThreadId),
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
          <ThreadWithContextUsage resourceId={resourceId} threadId={threadId} />
        </div>
      </HistoryPagingProvider>
    </AssistantRuntimeProvider>
  )
}
