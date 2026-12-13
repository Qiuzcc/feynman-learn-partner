import { useAuiState } from '@assistant-ui/react'
import { useMemo, type FC } from 'react'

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
import { RUN_LIMIT_MESSAGE } from './chat-runtime-registry'

export type AssistantProps = {
  resourceId: string
  threadId: string
  contextUsageLimit?: number
  initialPage: HistoryPage
  canStartRun: boolean
}

const ContextUsageSlot: FC<{
  resourceId: string
  threadId: string
  contextUsageLimit?: number
}> = ({ resourceId, threadId, contextUsageLimit }) => {
  const isRunning = useAuiState(state => state.thread.isRunning)

  return (
    <ContextUsageIndicator
      resourceId={resourceId}
      threadId={threadId}
      contextUsageLimit={contextUsageLimit}
      isRunning={isRunning}
    />
  )
}

const ThreadWithContextUsage: FC<{
  resourceId: string
  threadId: string
  contextUsageLimit?: number
  canSend: boolean
  sendDisabledReason?: string
}> = ({
  resourceId,
  threadId,
  contextUsageLimit,
  canSend,
  sendDisabledReason,
}) => {
  // Keep this component type stable across runs: rebuilding it when `isRunning`
  // flips would remount the indicator and drop its open panel and in-flight
  // compaction state. The run subscription lives inside `ContextUsageSlot`.
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  const hasKnowledgeDoc = knowledgeDoc !== null && knowledgeDoc.threadId !== ''
  const startOrOpen = knowledgeDoc?.startOrOpen

  const components = useMemo<ThreadComponents>(
    () => ({
      ComposerContextUsage: () => (
        <ContextUsageSlot
          resourceId={resourceId}
          threadId={threadId}
          contextUsageLimit={contextUsageLimit}
        />
      ),
      ...(hasKnowledgeDoc ? { ExchangeTail: KnowledgeDocExchangeSlot } : {}),
    }),
    [resourceId, threadId, contextUsageLimit, hasKnowledgeDoc],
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
      canSend={canSend}
      sendDisabledReason={sendDisabledReason}
    />
  )
}

export const Assistant = ({
  resourceId,
  threadId,
  contextUsageLimit,
  initialPage,
  canStartRun,
}: AssistantProps) => {
  return (
    <HistoryPagingProvider
      resourceId={resourceId}
      threadId={threadId}
      initialPage={initialPage}
    >
      <div className="h-full min-h-0 min-w-0 flex-1">
        <ThreadWithContextUsage
          resourceId={resourceId}
          threadId={threadId}
          contextUsageLimit={contextUsageLimit}
          canSend={canStartRun}
          sendDisabledReason={canStartRun ? undefined : RUN_LIMIT_MESSAGE}
        />
      </div>
    </HistoryPagingProvider>
  )
}
