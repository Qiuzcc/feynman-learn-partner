import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { ServiceFeedback } from '@/features/auth/service-feedback'
import { ChatTool } from './chat-tool'
import { ChatProcessGroup, ChatReplyIndicator } from './chat-process'
import { MermaidBlock } from '@/components/markdown/mermaid/block'
import type { Scope } from '@/lib/workspace'
import { KNOWLEDGE_DOC_COMMAND } from '@/lib/slash-commands'
import { clientRelease } from '@/lib/config'
import { diagnosticText, type Diagnostic } from '@/lib/telemetry'
import { useCallback, useState, useMemo, type FC } from 'react'
import { useAuiState } from '@assistant-ui/react'
import { useAISDKChat } from '@assistant-ui/ai-sdk'
import type { UIMessage } from 'ai'

import { estimateContextTokens } from '@feynman-learn-partner/contracts'
import type {
  ConversationModelConfig,
  ConversationModelConfigInput,
} from '@/lib/http/rpc-types'

import { ContextUsageIndicator } from '@/components/assistant-ui/elements/context-usage.aui'
import {
  Thread,
  type ThreadActions,
  type ThreadComponents,
  type ThreadProps,
} from '@/components/assistant-ui/elements/thread.aui'
import { useOptionalKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'
import { KnowledgeDocExchangeSlot } from '@/features/knowledge-doc/knowledge-doc-exchange'
import { invalidateModelOptions } from '@/features/settings/models/use-model-options'
import { WelcomeHero } from '@/components/welcome-hero'
import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import { compactThreadContext } from '../conversations/compact-thread-context'
import { getContextUsage } from '../conversations/api'
import type { HistoryPage } from '../messages/history-page'
import { useHistoryPaging } from './history-paging'
import { PublicModelMenu } from '@/components/workspace/public-model-menu'
import { ModelSelector } from './model-selector'

export type AssistantProps = {
  diagnostic?: Diagnostic
  issue?: PublicServiceIssue
  onRetryOffline?: () => void
  actions?: Omit<ThreadActions, 'editableMessageId' | 'slashCommand'>
  scope: Scope
  threadId: string
  contextUsageLimit: number
  modelConfig: ConversationModelConfig | null
  onModelConfigChange: (
    input: ConversationModelConfigInput,
  ) => Promise<{ ok: true } | { ok: false; message: string }>
  modelOptions: {
    publicName?: string
    models: Parameters<typeof ModelSelector>[0]['models']
    status: Parameters<typeof ModelSelector>[0]['status']
  }
  sendDisabledReason?: ThreadProps['sendDisabledReason']
  initialPage: HistoryPage
}

const ContextUsageSlot: FC<{
  scope: Scope
  threadId: string
  contextUsageLimit: number
  disabled: boolean
}> = ({ scope, threadId, contextUsageLimit, disabled }) => {
  const isRunning = useAuiState(state => state.thread.isRunning)
  const chat = useAISDKChat<UIMessage<Record<string, unknown>>>()
  const loadEstimate = useCallback(
    async (signal: AbortSignal) => {
      const usage = await getContextUsage(scope, threadId, undefined, signal)
      return estimateContextTokens(usage)
    },
    [scope, threadId],
  )
  function onCompact(messageId: string) {
    return compactThreadContext(scope, threadId, contextEstimate => {
      // 与自动整理共用消息上的估算值，切换会话后仍可从运行时恢复。
      chat?.setMessages(messages =>
        messages.map(message =>
          message.id === messageId
            ? { ...message, metadata: { ...message.metadata, contextEstimate } }
            : message,
        ),
      )
    })
  }
  return (
    <ContextUsageIndicator
      signal={scope.signal}
      loadEstimate={loadEstimate}
      onCompact={onCompact}
      contextUsageLimit={contextUsageLimit}
      isRunning={isRunning}
      triggerDisabled={disabled}
    />
  )
}

function DiagnosticCopy({ details }: { details: Diagnostic }) {
  const [result, setResult] = useState('')
  const text = diagnosticText(details, clientRelease)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('已复制')
    } catch {
      setResult(text)
    }
  }
  return (
    <div className="flex flex-wrap gap-2 text-meta">
      <button type="button" className="underline" onClick={copy}>
        复制排障信息
      </button>
      <span role="status">{result}</span>
    </div>
  )
}
export const Assistant = ({
  diagnostic,
  issue,
  onRetryOffline,
  actions,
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
  const masked = useWorkspaceMasked()
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  const latestUserMessageId = useAuiState(
    state =>
      state.thread.messages.findLast(message => message.role === 'user')?.id ??
      null,
  )
  const commandAnchorId = useAuiState(
    state =>
      state.thread.messages.findLast(
        message => message.role === 'assistant' || message.role === 'user',
      )?.id,
  )
  const hasKnowledgeDoc = knowledgeDoc !== null && knowledgeDoc.threadId !== ''
  const workflowBlocked =
    knowledgeDoc?.threadId === threadId && knowledgeDoc.blocksSend
  const canEditInput = !sendDisabledReason
  const canSend = canEditInput && !workflowBlocked
  const reason =
    sendDisabledReason ??
    (workflowBlocked
      ? '可先输入消息，完成或放弃知识文档生成后再发送'
      : undefined)
  const startOrOpen = knowledgeDoc?.startOrOpen
  const threadActions = useMemo<ThreadActions>(
    () => ({
      ...actions,
      editableMessageId: workflowBlocked ? null : latestUserMessageId,
      slashCommand: startOrOpen
        ? {
            item: KNOWLEDGE_DOC_COMMAND,
            disabled: !commandAnchorId || workflowBlocked,
            onExecute: () => {
              if (!workflowBlocked && commandAnchorId)
                void startOrOpen(commandAnchorId)
            },
          }
        : undefined,
    }),
    [
      actions,
      latestUserMessageId,
      startOrOpen,
      commandAnchorId,
      workflowBlocked,
    ],
  )

  const ComposerContextUsage = useMemo<
    ThreadComponents['ComposerContextUsage']
  >(
    () =>
      ({ disabled }) => (
        <ContextUsageSlot
          disabled={disabled}
          scope={scope}
          threadId={threadId}
          contextUsageLimit={contextUsageLimit}
        />
      ),
    [scope, threadId, contextUsageLimit],
  )
  const components = useMemo<ThreadComponents>(
    () => ({
      Welcome: WelcomeHero,
      Indicator: ChatReplyIndicator,
      ProcessGroup: ChatProcessGroup,
      ToolFallback: ChatTool,
      Mermaid: MermaidBlock,
      ComposerNotice: ({ focusInput }) =>
        issue || diagnostic || (knowledgeDoc?.issue && !knowledgeDoc.run) ? (
          <>
            {issue ? (
              <ServiceFeedback
                issue={issue}
                onBeforeLogin={focusInput}
                onRetryOffline={onRetryOffline}
              />
            ) : knowledgeDoc?.issue && !knowledgeDoc.run ? (
              <ServiceFeedback
                issue={knowledgeDoc.issue}
                onBeforeLogin={focusInput}
              />
            ) : null}
            {diagnostic && (
              <DiagnosticCopy key={diagnostic.time} details={diagnostic} />
            )}
          </>
        ) : null,
      composerExtra:
        scope.kind === 'anonymous' ? (
          <PublicModelMenu
            displayName={modelOptions.publicName ?? '公共模型'}
          />
        ) : (
          <ModelSelector
            key={threadId}
            onRetry={() => invalidateModelOptions(scope)}
            modelConfig={modelConfig}
            models={modelOptions.models}
            status={modelOptions.status}
            onChange={onModelConfigChange}
          />
        ),
      ComposerContextUsage,
      ...(hasKnowledgeDoc ? { ExchangeTail: KnowledgeDocTail } : {}),
    }),
    [
      scope,
      threadId,
      ComposerContextUsage,
      modelConfig,
      onModelConfigChange,
      modelOptions,
      issue,
      diagnostic,
      onRetryOffline,
      knowledgeDoc,
      hasKnowledgeDoc,
    ],
  )

  return (
    <div className="h-full min-h-0 min-w-0 flex-1">
      <Thread
        actions={threadActions}
        overlaysDisabled={masked}
        components={components}
        paging={paging}
        canEditInput={canEditInput}
        canSend={canSend}
        sendDisabledReason={reason}
      />
    </div>
  )
}

function KnowledgeDocTail({ messageId }: { messageId: string | null }) {
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  const clientRunId = knowledgeDoc?.clientAnchorRunId
  const serverId = clientRunId
    ? knowledgeDoc.runs.find(run => run.runId === clientRunId)?.anchorMessageId
    : null
  // 实时回复与历史消息的 ID 可能不同，只有持久化锚点不在列表中时才回退。
  const preferClientAnchor = useAuiState(
    state =>
      !!clientRunId &&
      serverId !== knowledgeDoc?.clientAnchorMessageId &&
      !state.thread.messages.some(message => message.id === serverId),
  )
  // 旧记录锚在用户消息上，将它交给同一轮最后一条回复，不能跨到下一轮。
  const legacyUserId = useAuiState(state => {
    if (messageId === null) return null
    const { messages } = state.thread
    const { index, role } = state.message
    if (messages[index + 1]?.role === 'assistant') {
      return role === 'user' ? false : null
    }
    if (role !== 'assistant') return null
    let previous = index - 1
    while (messages[previous]?.role === 'assistant') previous--
    return messages[previous]?.role === 'user' ? messages[previous]?.id : null
  })
  if (legacyUserId === false) return null
  return (
    <KnowledgeDocExchangeSlot
      messageId={messageId}
      legacyUserId={legacyUserId}
      preferClientAnchor={preferClientAnchor}
    />
  )
}
