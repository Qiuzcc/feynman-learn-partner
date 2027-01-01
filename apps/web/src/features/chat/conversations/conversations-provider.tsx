import { useThreadWrites } from './use-thread-writes'
import type { WriteIssue } from './conversations-context'
import { useOrganizationActions } from './use-organization-actions'
import { useConversationActions } from './use-conversation-actions'
import { errorMessage } from './conversation-error'
import { decodePathname } from './conversation-path'
import { useNavigationIntent } from './use-navigation-intent'
import { useConversationNavigation } from './use-conversation-navigation'
import type { ConversationControls } from './conversation-controls'
import { useDraftConversation } from './use-draft-conversation'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from '@tanstack/react-router'

import type { ConversationMessagesPage } from '@/lib/http/rpc-types'

import { useRuntimeStore } from './chat-runtime-registry'

import { Button } from '@/components/ui/button'

import {
  ConversationsContext,
  type LiveConversationsValue,
} from './conversations-context'
import { useConversationList } from './use-conversation-list'

const DEFAULT_SETTLE_TIMEOUT_MS = 5_000

export function ConversationsProvider({
  children,
  skipSuggestions = false,
  settleTimeoutMs = DEFAULT_SETTLE_TIMEOUT_MS,
}: {
  children: ReactNode
  skipSuggestions?: boolean
  settleTimeoutMs?: number
}) {
  const scope = useWorkspaceScope()

  const { pathname: rawPathname } = useLocation()
  // 与 parseChatThreadId 及“已在目标 URL”比较共用解码后的 pathname，
  // 避免编码过的 id 与原始 id 比较失败导致重复 push。
  const pathname = useMemo(() => decodePathname(rawPathname), [rawPathname])

  const list = useConversationList(scope, skipSuggestions)
  const actions = useOrganizationActions(scope, list.sidebar)
  const {
    conversations,
    welcomeSuggestions,
    previewTitle,
    applyGeneratedTitle,
  } = list
  const { intent, navigation, navigationError } = useNavigationIntent(scope)
  const [loadedThreadId, publishLoaded] = useState<string | null>(null)
  const loaded = useRef<string | null>(null)
  const getLoadedId = useCallback(() => loaded.current, [])
  const setLoadedThreadId = useCallback((id: string | null) => {
    loaded.current = id
    publishLoaded(id)
  }, [])
  const [page, setPage] = useState<ConversationMessagesPage>({
    messages: [],
    hasMore: false,
    nextCursor: null,
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const runtimeStore = useRuntimeStore(scope.signal)
  const registry = runtimeStore.getInitialState()
  const dirtyThreadIdsRef = useRef(new Set<string>())
  const pendingRef = useRef(false)
  const stopAndSettle = useCallback(
    async (runtimeKey: string): Promise<boolean> => {
      const runtime = runtimeStore
        .getState()
        .records.find(record => record.runtimeKey === runtimeKey)?.runtime
      if (!runtime || !runtime.thread.getState().isRunning) return false

      return new Promise<boolean>(resolve => {
        let finished = false
        let unsubscribe = () => {}
        const finish = (timedOut: boolean) => {
          if (finished) return
          finished = true
          clearTimeout(timeout)
          unsubscribe()
          resolve(timedOut)
        }
        const timeout = setTimeout(() => finish(true), settleTimeoutMs)

        unsubscribe = runtime.thread.subscribe(() => {
          if (!runtime.thread.getState().isRunning) finish(false)
        })
        if (!runtime.thread.getState().isRunning) {
          finish(false)
          return
        }
        runtime.thread.cancelRun()
      })
    },
    [runtimeStore, settleTimeoutMs],
  )

  const runTransition = useCallback(
    async (operation: () => Promise<void>): Promise<boolean> => {
      if (scope.signal.aborted || pendingRef.current) return false
      pendingRef.current = true
      setPending(true)
      setError(null)

      try {
        await operation()
        return !scope.signal.aborted
      } catch (cause) {
        if (!scope.signal.aborted) setError(errorMessage(cause))
        return false
      } finally {
        pendingRef.current = false
        if (!scope.signal.aborted) setPending(false)
      }
    },
    [scope],
  )

  const clearDirty = useCallback((id: string) => {
    dirtyThreadIdsRef.current.delete(id)
  }, [])
  const isDirty = useCallback(
    (id: string) => dirtyThreadIdsRef.current.has(id),
    [],
  )
  const [writeIssues, setIssues] = useState<WriteIssue[]>([])
  const issue = useCallback(
    (next: WriteIssue) => {
      if (scope.signal.aborted) return
      setIssues(old => {
        const rest = old.filter(
          item =>
            item.id !== next.id ||
            item.operation !== next.operation ||
            item.messageId !== next.messageId,
        )
        return next.message ? [...rest, next] : rest
      })
    },
    [scope],
  )
  const dismissIssue = useCallback(
    (item: WriteIssue) => setIssues(old => old.filter(e => e !== item)),
    [],
  )
  const isGenerating = useCallback(
    (id: string) => runtimeStore.getState().runningThreadIds.includes(id),
    [runtimeStore],
  )
  const controls: ConversationControls = {
    issue,
    isGenerating,
    intent,
    getLoadedId,
    scope,
    pathname,
    pending,
    loadedThreadId,
    setLoadedThreadId,
    setPage,
    clearDirty,
    isDirty,
    registry,
    list,
    runTransition,
    setError,
  }
  const {
    draftModelConfig,
    setDraftModelConfig,
    create,
    ensureDraftThread,
    openDraft,
    createInFolder,
    draftFolderId,
    failedMoves,
    retryMove,
    clearFailedMove,
  } = useDraftConversation(controls, actions.move)
  const organization = useMemo(
    () => ({
      ...actions,
      move: async (id: string, folderId: string | null) => {
        await actions.move(id, folderId)
        if (!scope.signal.aborted) clearFailedMove(id)
      },
    }),
    [scope, actions, clearFailedMove],
  )
  const navigationActions = useConversationNavigation(controls, openDraft)
  const { select, applyConversation, loading, loadFailed, retry } =
    navigationActions
  const {
    isSavingModel,
    remove,
    rename,
    updateModelConfig,
    lastDeletedThreadId = null,
  } = useConversationActions(
    controls,
    openDraft,
    applyConversation,
    stopAndSettle,
  )
  const { fork, forkingMessageId } = useThreadWrites(
    controls,
    navigationActions,
    isSavingModel,
  )
  const retryNavigation = useCallback(() => {
    if (navigationError) void select(navigationError.id)
  }, [navigationError, select])
  const markThreadDirty = useCallback((threadId: string) => {
    dirtyThreadIdsRef.current.add(threadId)
  }, [])

  const value = useMemo<LiveConversationsValue>(
    () => ({
      runtimeStore,
      attachRuntime: registry.attachRuntime,
      updateRuntimeRunning: registry.updateRuntimeRunning,
      updateRuntimeHasMessages: registry.updateRuntimeHasMessages,
      tryReserveRun: registry.tryReserveRun,
      releaseRun: registry.releaseRun,
      createInFolder,
      draftFolderId,
      failedMoves,
      retryMove,
      organization,
      sidebar: list.sidebar,
      lastDeletedThreadId,
      conversations,
      draftModelConfig,
      setDraftModelConfig,
      updateModelConfig,
      welcomeSuggestions,
      loadedThreadId,
      page,
      loading,
      navigation,
      navigationError,
      retryNavigation,
      selectedThreadId: navigation ? navigation.targetId : loadedThreadId,
      pending,
      error: navigationError?.message ?? error,
      create,
      ensureDraftThread,
      fork,
      forkingMessageId,
      writeIssues,
      dismissIssue,
      select,
      rename,
      remove,
      markThreadDirty,
      previewTitle,
      applyGeneratedTitle,
    }),
    [
      applyGeneratedTitle,
      createInFolder,
      draftFolderId,
      failedMoves,
      retryMove,
      organization,
      list.sidebar,
      lastDeletedThreadId,
      conversations,
      create,
      draftModelConfig,
      setDraftModelConfig,
      ensureDraftThread,
      error,
      fork,
      forkingMessageId,
      writeIssues,
      dismissIssue,
      loadedThreadId,
      loading,
      navigation,
      navigationError,
      retryNavigation,
      markThreadDirty,
      page,
      pending,
      previewTitle,
      registry,
      runtimeStore,
      remove,
      rename,
      select,
      updateModelConfig,
      welcomeSuggestions,
    ],
  )

  return (
    <ConversationsContext.Provider value={value}>
      {loadFailed && <Button onClick={retry}>重试加载会话</Button>}
      {children}
    </ConversationsContext.Provider>
  )
}
