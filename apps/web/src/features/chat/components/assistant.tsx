import type { Scope } from '@/lib/workspace'
import { useMemo, type FC } from 'react'
import { useAuiState } from '@assistant-ui/react'

import type {
  ConversationModelConfig,
  ConversationModelConfigInput,
} from '@feynman-learn-partner/contracts'

import { ContextUsageIndicator } from '@/features/chat/assistant-ui/elements/context-usage.aui'
import { ModelSelector } from '@/features/chat/assistant-ui/elements/model-selector.aui'
import {
  Thread,
  type ThreadComponents,
} from '@/features/chat/assistant-ui/elements/thread.aui'
import { useOptionalKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'
import { KnowledgeDocExchangeSlot } from '@/features/knowledge-doc/knowledge-doc-exchange'
import { invalidateModelOptions } from '@/features/settings/models/use-model-options'
import { WelcomeHero } from '@/components/chat/welcome-hero'
import { compactThreadContext } from '../conversations/compact-thread-context'
import type { HistoryPage } from '../messages/history-page'
import { useHistoryPaging } from './history-paging'

export type AssistantProps = {
  scope: Scope
  threadId: string
  contextUsageLimit?: number
  modelConfig: ConversationModelConfig | null
  onModelConfigChange: (
    input: ConversationModelConfigInput,
  ) => Promise<{ ok: true } | { ok: false; message: string }>
  modelOptions: {
    models: Parameters<typeof ModelSelector>[0]['models']
    status: Parameters<typeof ModelSelector>[0]['status']
  }
  sendDisabledReason?: string
  initialPage: HistoryPage
}

const ContextUsageSlot: FC<{
  scope: Scope
  threadId: string
  contextUsageLimit?: number
}> = ({ scope, threadId, contextUsageLimit }) => {
  const isRunning = useAuiState(state => state.thread.isRunning)
  return (
    <ContextUsageIndicator
      signal={scope.signal}
      onCompact={() => compactThreadContext(scope, threadId)}
      contextUsageLimit={contextUsageLimit}
      isRunning={isRunning}
    />
  )
}

export const Assistant = ({
  scope,
  threadId,
  contextUsageLimit,
  modelConfig,
  onModelConfigChange,
  modelOptions,
  initialPage,
  sendDisabledReason,
}: AssistantProps) => {
  const paging = useHistoryPaging(scope, threadId, initialPage)
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  const latestUserMessageId = useAuiState(
    state =>
      state.thread.messages.filter(message => message.role === 'user').at(-1)
        ?.id ?? null,
  )
  const hasKnowledgeDoc = knowledgeDoc !== null && knowledgeDoc.threadId !== ''
  const startOrOpen = knowledgeDoc?.startOrOpen

  const components = useMemo<ThreadComponents>(
    () => ({
      Welcome: WelcomeHero,
      ComposerExtra: () => (
        <ModelSelector
          onRetry={() => invalidateModelOptions(scope)}
          modelConfig={modelConfig}
          models={modelOptions.models}
          status={modelOptions.status}
          onChange={onModelConfigChange}
        />
      ),
      ComposerContextUsage: () => (
        <ContextUsageSlot
          scope={scope}
          threadId={threadId}
          contextUsageLimit={contextUsageLimit}
        />
      ),
      ...(hasKnowledgeDoc ? { ExchangeTail: KnowledgeDocExchangeSlot } : {}),
    }),
    [
      scope,
      threadId,
      contextUsageLimit,
      modelConfig,
      onModelConfigChange,
      modelOptions,
      hasKnowledgeDoc,
    ],
  )

  const onKnowledgeDocCommand = useMemo(
    () =>
      startOrOpen
        ? () => {
            void startOrOpen(latestUserMessageId ?? undefined)
          }
        : undefined,
    [startOrOpen, latestUserMessageId],
  )

  return (
    <div className="h-full min-h-0 min-w-0 flex-1">
      <Thread
        components={components}
        paging={paging}
        onKnowledgeDocCommand={onKnowledgeDocCommand}
        canSend={!sendDisabledReason}
        sendDisabledReason={sendDisabledReason}
      />
    </div>
  )
}
