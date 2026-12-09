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
import { createChatTransport } from '@/lib/chat-transport'

export type AssistantProps = {
  resourceId: string
  threadId: string
  initialMessages: UIMessage[]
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

const ThreadWithContextUsage: FC<{ resourceId: string; threadId: string }> = ({
  resourceId,
  threadId,
}) => {
  // Keep this component type stable across runs: rebuilding it when `isRunning`
  // flips would remount the indicator and drop its open panel and in-flight
  // compaction state. The run subscription lives inside `ContextUsageSlot`.
  const components = useMemo<ThreadComponents>(
    () => ({
      ComposerContextUsage: () => (
        <ContextUsageSlot resourceId={resourceId} threadId={threadId} />
      ),
    }),
    [resourceId, threadId],
  )

  return <Thread components={components} />
}

export const Assistant = ({
  resourceId,
  threadId,
  initialMessages,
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
      <div className="h-dvh min-w-0 flex-1">
        <ThreadWithContextUsage resourceId={resourceId} threadId={threadId} />
      </div>
    </AssistantRuntimeProvider>
  )
}
