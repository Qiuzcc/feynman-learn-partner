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
import {
  HistoryPagingProvider,
  type HistoryPage,
} from '@/features/chat/components/history-paging'
import { RUN_LIMIT_MESSAGE } from '../runtime/chat-runtime-registry'

import { WelcomeHero } from './welcome-hero'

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
  modelBlockReason?: string
  initialPage: HistoryPage
  canStartRun: boolean
}

const ContextUsageSlot: FC<{
  scope: Scope
  threadId: string
  contextUsageLimit?: number
}> = ({ scope, threadId, contextUsageLimit }) => {
  const isRunning = useAuiState(state => state.thread.isRunning)
  return (
    <ContextUsageIndicator
      scope={scope}
      threadId={threadId}
      contextUsageLimit={contextUsageLimit}
      isRunning={isRunning}
    />
  )
}

const ThreadWithContextUsage: FC<
  Omit<AssistantProps, 'initialPage' | 'canStartRun'> & {
    canSend: boolean
    sendDisabledReason?: string
  }
> = ({
  scope,
  threadId,
  contextUsageLimit,
  modelConfig,
  onModelConfigChange,
  modelOptions,
  modelBlockReason,
  canSend,
}) => {
  // Keep this component type stable across runs so the indicator does not remount
  // when the runtime starts or stops.
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  const latestUserMessageId = useAuiState(state =>
    state.thread.messages.filter(message => message.role === 'user').at(-1)?.id ?? null,
  )
  const hasKnowledgeDoc = knowledgeDoc !== null && knowledgeDoc.threadId !== ''
  const startOrOpen = knowledgeDoc?.startOrOpen

  const components = useMemo<ThreadComponents>(
    () => ({
      Welcome: WelcomeHero,
      ComposerExtra: () => (
        <ModelSelector
          scope={scope}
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
    <Thread
      components={components}
      onKnowledgeDocCommand={onKnowledgeDocCommand}
      canSend={canSend && !modelBlockReason}
      sendDisabledReason={
        modelBlockReason ?? (canSend ? undefined : RUN_LIMIT_MESSAGE)
      }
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
  modelBlockReason,
  initialPage,
  canStartRun,
}: AssistantProps) => {
  return (
    <HistoryPagingProvider
      scope={scope}
      threadId={threadId}
      initialPage={initialPage}
    >
      <div className="h-full min-h-0 min-w-0 flex-1">
        <ThreadWithContextUsage
          scope={scope}
          threadId={threadId}
          contextUsageLimit={contextUsageLimit}
          modelConfig={modelConfig}
          onModelConfigChange={onModelConfigChange}
          modelOptions={modelOptions}
          modelBlockReason={modelBlockReason}
          canSend={canStartRun}
        />
      </div>
    </HistoryPagingProvider>
  )
}
