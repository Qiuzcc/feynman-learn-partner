import { ConversationApiError } from '@/lib/http/request'
import {
  PublicServiceIssueSchema,
  type PublicServiceIssue,
} from '@feynman-learn-partner/contracts'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import {
  AssistantRuntimeProvider,
  type AssistantRuntime,
} from '@assistant-ui/react'
import { useAISDKChat, useChatRuntime } from '@assistant-ui/ai-sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import type {
  ConversationModelConfig,
  ConversationModelConfigInput,
} from '@/lib/http/rpc-types'
import { DEFAULT_CONTEXT_USAGE_LIMIT } from '@feynman-learn-partner/contracts'
import { useModelOptions } from '@/features/settings/models/use-model-options'

import { Assistant } from '../components/assistant'
import { useChatRuntimeViewTarget } from './chat-runtime-view-context'

import { createChatTransport } from './chat-transport'
import { getConversationMessages } from '../conversations/api'
import { collapseVisibleThreadPath } from '../messages/linear-thread'
import {
  DRAFT_THREAD_ID,
  useConversations,
} from '../conversations/conversations-context'
import { RUN_LIMIT_MESSAGE } from '../conversations/chat-runtime-registry'
import { renderableMessages } from '../messages/renderable-messages'
import type { HistoryPage } from '../messages/history-page'
import type { UIMessage } from 'ai'

export type ConversationRuntimeSlotProps = {
  runtimeKey: string
  threadId: string
  initialMessages: UIMessage[]
  initialPage: HistoryPage
}

type ChatHelpers = ReturnType<typeof useAISDKChat>

function ChatRuntimeAccess({
  onReady,
}: {
  onReady: (chat: ChatHelpers) => void
}) {
  const chat = useAISDKChat()
  useEffect(() => {
    onReady(chat)
    return () => onReady(undefined)
  }, [chat, onReady])
  return null
}

export function ConversationRuntimeSlot({
  runtimeKey,
  threadId,
  initialMessages,
  initialPage,
}: ConversationRuntimeSlotProps) {
  const {
    conversations,
    draftModelConfig,
    setDraftModelConfig,
    updateModelConfig,
    welcomeSuggestions,
    canStartRun,
    ensureDraftThread,
    previewTitle,
    applyGeneratedTitle,
    markThreadDirty,
    attachRuntime,
    updateRuntimeRunning,
    updateRuntimeHasMessages,
    detachRuntime,
    tryReserveRun,
    releaseRun,
    fork,
  } = useConversations()
  const scope = useWorkspaceScope()
  const [resolvedThreadId, setResolvedThreadId] = useState(threadId)
  const [issue, setIssue] = useState<PublicServiceIssue>()
  const offline = useRef(false)
  const chatRef = useRef<ChatHelpers>(undefined)
  const isDraft = threadId === DRAFT_THREAD_ID
  const modelOptions = useModelOptions()
  const conversation = conversations.find(item => item.id === resolvedThreadId)
  const modelConfig = useMemo<ConversationModelConfig | null>(() => {
    if (!isDraft && conversation?.modelConfig) return conversation.modelConfig
    if (isDraft && draftModelConfig) {
      return {
        modelEntryId: draftModelConfig.modelEntryId,
        reasoningLevel: draftModelConfig.reasoningLevel ?? null,
        contextUsageLimit: draftModelConfig.contextUsageLimit,
      }
    }
    const defaults = modelOptions.defaults
    return defaults?.modelEntryId
      ? {
          modelEntryId: defaults.modelEntryId,
          reasoningLevel: defaults.reasoningLevel,
          contextUsageLimit: defaults.contextUsageLimit,
        }
      : null
  }, [
    conversation?.modelConfig,
    draftModelConfig,
    isDraft,
    modelOptions.defaults,
  ])
  const contextUsageLimit =
    (isDraft
      ? (draftModelConfig?.contextUsageLimit ??
        modelOptions.defaults?.contextUsageLimit)
      : conversation?.contextUsageLimit) ?? DEFAULT_CONTEXT_USAGE_LIMIT
  const modelBlockReason =
    scope.kind === 'member' && isDraft && modelOptions.status === 'ready'
      ? modelOptions.models.length === 0
        ? { placeholder: '请先配置模型，即可开始对话', disableTools: true }
        : !draftModelConfig && !modelOptions.defaults?.modelEntryId
          ? '请先选择模型'
          : undefined
      : undefined
  const onModelConfigChange = useCallback(
    async (
      input: ConversationModelConfigInput,
    ): Promise<{ ok: true } | { ok: false; message: string }> => {
      if (isDraft) {
        setDraftModelConfig(input)
        return { ok: true }
      }
      return updateModelConfig(resolvedThreadId, input)
    },
    [isDraft, resolvedThreadId, setDraftModelConfig, updateModelConfig],
  )
  const [hasMessages, setHasMessages] = useState(initialMessages.length > 0)
  const replaceFromMessageIdRef = useRef<string | null>(null)
  const pendingMutationRef = useRef(false)
  const editSnapshot = useRef<{ messages: UIMessage[]; id: string } | null>(
    null,
  )
  const retryEdit = useRef<{
    message: UIMessage
    id: string
    text: string
  } | null>(null)
  const latestRequest = useRef<{ threadId: string; message: UIMessage } | null>(
    null,
  )
  const runtimeRef = useRef<AssistantRuntime | null>(null)
  const suggestions = useMemo(
    () => welcomeSuggestions.map(prompt => ({ prompt })),
    [welcomeSuggestions],
  )
  const { target } = useChatRuntimeViewTarget()
  const viewTarget = target?.runtimeKey === runtimeKey ? target.element : null

  const beforeSend = useCallback(async () => {
    latestRequest.current = null
    retryEdit.current = null
    setIssue(undefined)
    if (!tryReserveRun(runtimeKey, threadId)) {
      throw new Error(RUN_LIMIT_MESSAGE)
    }
    try {
      if (threadId !== DRAFT_THREAD_ID) return threadId
      const id = await ensureDraftThread(runtimeKey)
      scope.signal.throwIfAborted()
      setResolvedThreadId(id)
      return id
    } catch (error) {
      if (!scope.signal.aborted) releaseRun(runtimeKey)
      throw error
    }
  }, [
    ensureDraftThread,
    releaseRun,
    runtimeKey,
    scope,
    threadId,
    tryReserveRun,
  ])

  const handleChatReady = useCallback((chat: ChatHelpers) => {
    chatRef.current = chat
  }, [])
  const handleUserMessage = useCallback(
    (activeThreadId: string, message: UIMessage) => {
      latestRequest.current = { threadId: activeThreadId, message }
      previewTitle(activeThreadId, message)
      const chat = chatRef.current
      if (!chat) return
      chat.setMessages(current =>
        current.map(item =>
          item.id === message.id
            ? { ...item, metadata: message.metadata }
            : item,
        ),
      )
    },
    [previewTitle],
  )
  const finishEditMutation = useCallback(() => {
    if (!pendingMutationRef.current) return
    pendingMutationRef.current = false
    if (runtimeRef.current) collapseVisibleThreadPath(runtimeRef.current)
  }, [])

  // SDK 会在编辑请求发出前截断历史。明确拒绝时恢复原路径，结果不明时只读对账。
  function recoverGuestRequest(error: unknown) {
    const request = latestRequest.current
    const previous = editSnapshot.current
    editSnapshot.current = null
    pendingMutationRef.current = false
    if (!request) return
    const { message, threadId: id } = request
    const chat = chatRef.current
    if (!chat) return
    const rejected =
      error instanceof ConversationApiError &&
      error.code !== 'message_already_accepted' &&
      (error.status < 500 || error.issue)
    function restoreEdit() {
      if (
        !previous ||
        !chat ||
        !runtimeRef.current ||
        scope.signal.aborted ||
        latestRequest.current !== request
      )
        return
      chat.setMessages(previous.messages)
      const text = message.parts
        .filter(p => p.type === 'text')
        .map(p => p.text)
        .join('')
      if (
        error instanceof ConversationApiError &&
        error.issue?.service === 'search'
      )
        retryEdit.current = { message, id: previous.id, text }
      const composer = runtimeRef.current.thread.composer
      if (!composer.getState().text) composer.setText(text)
    }
    if (rejected) {
      restoreEdit()
      return
    }
    void getConversationMessages(scope, id)
      .then(page => {
        if (
          scope.signal.aborted ||
          !runtimeRef.current ||
          latestRequest.current !== request
        )
          return
        if (!page.messages.some(m => m.id === message.id)) return restoreEdit()
        const saved = renderableMessages(page.messages)
        chat.setMessages(current => {
          const index = current.findIndex(m => m.id === saved[0]?.id)
          return index > 0 && page.hasMore
            ? [...current.slice(0, index), ...saved]
            : saved
        })
      })
      .catch(restoreEdit)
  }

  const transport = useMemo(
    () =>
      // The transport only reads the chat ref inside its send callback, never during render.
      // eslint-disable-next-line react-hooks/refs
      createChatTransport({
        scope,
        threadId,
        beforeSend,
        takeDisableSearch: () => {
          const value = offline.current
          offline.current = false
          return value
        },
        onUserMessage: handleUserMessage,
        getReplaceFromMessageId: () => {
          const messageId = replaceFromMessageIdRef.current
          replaceFromMessageIdRef.current = null
          return messageId
        },
        onEditStart: () => {
          pendingMutationRef.current = true
        },
      }),
    [beforeSend, handleUserMessage, scope, threadId],
  )
  const messages = useMemo(
    () => renderableMessages(initialMessages),
    [initialMessages],
  )

  const runtime = useChatRuntime({
    id: runtimeKey,
    messages,
    transport,
    suggestions: hasMessages ? [] : suggestions,
    onData: part => {
      if (!scope.signal.aborted && part.type === 'data-public-service') {
        setIssue(PublicServiceIssueSchema.safeParse(part.data).data)
        return
      }
      if (scope.signal.aborted || part.type !== 'data-thread-title') return
      const data = part.data
      if (!data || typeof data !== 'object') return
      const { threadId, title } = data as Record<string, unknown>
      if (
        typeof threadId === 'string' &&
        threadId === resolvedThreadId &&
        typeof title === 'string'
      ) {
        applyGeneratedTitle(threadId, title)
      }
    },
    onFinish: ({ isError, isAbort, finishReason }) => {
      if (scope.signal.aborted) return
      releaseRun(runtimeKey)
      if (scope.kind === 'anonymous' && isError) return
      if (
        scope.kind === 'anonymous' &&
        !isAbort &&
        finishReason === 'interrupted'
      ) {
        recoverGuestRequest(undefined)
        return
      }
      editSnapshot.current = null
      finishEditMutation()
    },
    onError: error => {
      if (scope.signal.aborted) return
      if (error instanceof ConversationApiError && error.issue)
        setIssue(error.issue)
      releaseRun(runtimeKey)
      if (scope.kind === 'anonymous') recoverGuestRequest(error)
      else finishEditMutation()
    },
  })

  useEffect(() => {
    runtimeRef.current = runtime
    attachRuntime(runtimeKey, runtime)
    return () => {
      runtimeRef.current = null
      detachRuntime(runtimeKey)
    }
  }, [attachRuntime, detachRuntime, runtime, runtimeKey])

  useEffect(() => {
    const initialCount = runtime.thread.getState().messages?.length ?? 0
    let lastRunning = runtime.thread.getState().isRunning
    let lastMessageCount = initialCount
    return runtime.thread.subscribe(() => {
      if (scope.signal.aborted) return
      const state = runtime.thread.getState()
      const messageCount = state.messages?.length ?? 0
      if (state.isRunning !== lastRunning) {
        lastRunning = state.isRunning
        updateRuntimeRunning(runtimeKey, state.isRunning)
        if (!state.isRunning) finishEditMutation()
      }
      if (messageCount !== lastMessageCount) {
        lastMessageCount = messageCount
        updateRuntimeHasMessages?.(runtimeKey, messageCount > 0)
        setHasMessages(messageCount > 0)
      }
      if (state.isRunning || messageCount > initialCount) {
        markThreadDirty(threadId)
      }
    })
  }, [
    finishEditMutation,
    markThreadDirty,
    runtime,
    runtimeKey,
    scope,
    threadId,
    updateRuntimeHasMessages,
    updateRuntimeRunning,
  ])

  const retryOffline = useCallback(() => {
    const chat = chatRef.current
    if (
      !chat ||
      scope.signal.aborted ||
      chat.status === 'streaming' ||
      chat.status === 'submitted'
    )
      return
    const edit = retryEdit.current
    const index = edit ? chat.messages.findIndex(m => m.id === edit.id) : -1
    if (edit && index < 0) return
    offline.current = true
    if (edit) {
      retryEdit.current = null
      editSnapshot.current = { messages: chat.messages, id: edit.id }
      replaceFromMessageIdRef.current = edit.id
      const composer = runtimeRef.current?.thread.composer
      if (composer?.getState().text === edit.text) composer.setText('')
      chat.setMessages(chat.messages.slice(0, index))
    }
    const retry = edit ? chat.sendMessage(edit.message) : chat.regenerate()
    void retry.finally(() => {
      offline.current = false
    })
  }, [scope])
  const chatActions = useMemo(
    () => ({
      onEditSubmit: (messageId: string) => {
        if (scope.kind === 'anonymous' && chatRef.current)
          editSnapshot.current = {
            messages: chatRef.current.messages,
            id: messageId,
          }
        replaceFromMessageIdRef.current = messageId
      },
      onEditCancel: () => {
        replaceFromMessageIdRef.current = null
      },
      onFork: (messageId: string) => fork(resolvedThreadId, messageId),
    }),
    [fork, resolvedThreadId, scope.kind],
  )

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ChatRuntimeAccess onReady={handleChatReady} />
      {viewTarget
        ? createPortal(
            <Assistant
              issue={issue}
              onRetryOffline={retryOffline}
              actions={chatActions}
              scope={scope}
              threadId={resolvedThreadId}
              contextUsageLimit={contextUsageLimit}
              modelConfig={modelConfig}
              onModelConfigChange={onModelConfigChange}
              modelOptions={modelOptions}
              sendDisabledReason={
                modelBlockReason ??
                (canStartRun ? undefined : RUN_LIMIT_MESSAGE)
              }
              initialPage={initialPage}
            />,
            viewTarget,
          )
        : null}
    </AssistantRuntimeProvider>
  )
}
