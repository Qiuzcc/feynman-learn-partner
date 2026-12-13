import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import { Assistant } from './assistant'
import { useChatRuntimeViewTarget } from './chat-runtime-view-context'

import { createChatTransport } from './chat-transport'
import { DRAFT_THREAD_ID, useConversations } from './conversations-provider'
import { RUN_LIMIT_MESSAGE } from './chat-runtime-registry'
import { renderableMessages } from './renderable-messages'
import type { HistoryPage } from './history-paging'
import type { UIMessage } from 'ai'

export type ConversationRuntimeSlotProps = {
  runtimeKey: string
  threadId: string
  initialMessages: UIMessage[]
  initialPage: HistoryPage
}

export function ConversationRuntimeSlot({
  runtimeKey,
  threadId,
  initialMessages,
  initialPage,
}: ConversationRuntimeSlotProps) {
  const {
    resourceId,
    conversations,
    canStartRun,
    ensureDraftThread,
    autoTitle,
    markThreadDirty,
    attachRuntime,
    updateRuntimeRunning,
    updateRuntimeHasMessages,
    detachRuntime,
    tryReserveRun,
    releaseRun,
  } = useConversations()
  const [resolvedThreadId, setResolvedThreadId] = useState(threadId)
  const contextUsageLimit = conversations.find(
    conversation => conversation.id === resolvedThreadId,
  )?.contextUsageLimit
  const { target } = useChatRuntimeViewTarget()
  const viewTarget = target?.runtimeKey === runtimeKey ? target.element : null

  const beforeSend = useCallback(async () => {
    if (!tryReserveRun(runtimeKey, threadId)) {
      throw new Error(RUN_LIMIT_MESSAGE)
    }
    try {
      if (threadId !== DRAFT_THREAD_ID) return threadId
      const id = await ensureDraftThread(runtimeKey)
      setResolvedThreadId(id)
      return id
    } catch (error) {
      releaseRun(runtimeKey)
      throw error
    }
  }, [ensureDraftThread, releaseRun, runtimeKey, threadId, tryReserveRun])

  const transport = useMemo(
    () =>
      createChatTransport({
        resourceId: resourceId ?? '',
        threadId,
        beforeSend,
      }),
    [beforeSend, resourceId, threadId],
  )
  const messages = useMemo(
    () => renderableMessages(initialMessages),
    [initialMessages],
  )

  const runtime = useChatRuntime({
    id: runtimeKey,
    messages,
    transport,
    onFinish: options => {
      releaseRun(runtimeKey)
      void autoTitle(resolvedThreadId, options.messages)
    },
    onError: () => releaseRun(runtimeKey),
  })

  useEffect(() => {
    attachRuntime(runtimeKey, runtime)
    return () => detachRuntime(runtimeKey)
  }, [attachRuntime, detachRuntime, runtime, runtimeKey])

  useEffect(() => {
    const initialCount = runtime.thread.getState().messages?.length ?? 0
    let lastRunning = runtime.thread.getState().isRunning
    let lastMessageCount = initialCount
    return runtime.thread.subscribe(() => {
      const state = runtime.thread.getState()
      const messageCount = state.messages?.length ?? 0
      if (state.isRunning !== lastRunning) {
        lastRunning = state.isRunning
        updateRuntimeRunning(runtimeKey, state.isRunning)
      }
      if (messageCount !== lastMessageCount) {
        lastMessageCount = messageCount
        updateRuntimeHasMessages?.(runtimeKey, messageCount > 0)
      }
      if (state.isRunning || messageCount > initialCount) {
        markThreadDirty(threadId)
      }
    })
  }, [
    markThreadDirty,
    runtime,
    runtimeKey,
    threadId,
    updateRuntimeHasMessages,
    updateRuntimeRunning,
  ])

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {viewTarget
        ? createPortal(
            <Assistant
              resourceId={resourceId ?? ''}
              threadId={resolvedThreadId}
              contextUsageLimit={contextUsageLimit}
              initialPage={initialPage}
              canStartRun={canStartRun}
            />,
            viewTarget,
          )
        : null}
    </AssistantRuntimeProvider>
  )
}
