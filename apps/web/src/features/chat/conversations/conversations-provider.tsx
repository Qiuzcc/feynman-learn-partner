import { useThreadWrites } from './use-thread-writes'
import type { WriteIssue } from './conversations-context'
import { useOrganizationActions } from './use-organization-actions'
import { useConversationActions } from './use-conversation-actions'

import { decodePathname } from './conversation-path'
import { useNavigationIntent } from './use-navigation-intent'
import { useConversationNavigation } from './use-conversation-navigation'
import type { ConversationControls } from './conversation-controls'
import { useDraftConversation } from './use-draft-conversation'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from '@tanstack/react-router'

import type { ConversationMessagesPage } from '@/lib/http/rpc-types'

import {
  useRuntimeStore,
  type ChatRuntimeRecord,
} from './chat-runtime-registry'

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

  const [error, setError] = useState<string | null>(null)

  const runtimeStore = useRuntimeStore(scope.signal)
  const registry = runtimeStore.getInitialState()
  const dirtyThreadIdsRef = useRef(new Set<string>())
  const stopAndSettle = useCallback(
    (runtimeKey: string) =>
      new Promise<boolean>(resolve => {
        let finished = false
        let tracked: ChatRuntimeRecord['runtime'] = null
        let detach = () => {}
        function finish(timeout: boolean) {
          if (finished) return
          finished = true
          clearTimeout(timer)
          unsubscribe()
          detach()
          scope.signal.removeEventListener('abort', abort)
          resolve(timeout)
        }
        function abort() {
          finish(true)
        }
        function inspect() {
          if (finished) return
          const state = runtimeStore.getState()
          const runtime = state.records.find(
            r => r.runtimeKey === runtimeKey,
          )?.runtime
          if (runtime?.thread.getState().isRunning) {
            if (runtime === tracked) return
            detach()
            tracked = runtime
            detach = runtime.thread.subscribe(inspect)
            runtime.thread.cancelRun()
          } else if (!state.reservations.has(runtimeKey)) finish(false)
        }
        const timer = setTimeout(() => finish(true), settleTimeoutMs)
        const unsubscribe = runtimeStore.subscribe(inspect)
        scope.signal.addEventListener('abort', abort, { once: true })
        inspect()
      }),
    [runtimeStore, settleTimeoutMs, scope],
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
        if (next.message) return [...rest, next]
        return rest.length === old.length ? old : rest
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

    loadedThreadId,
    setLoadedThreadId,
    setPage,
    clearDirty,
    isDirty,
    registry,
    list,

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
  const { select, loading, loadFailed, retry } = navigationActions
  const { rename, updateModelConfig, isSavingModel } =
    useConversationActions(controls)
  const { fork, forkingMessageId, remove, isDeleting, verifyDeletion } =
    useThreadWrites(
      controls,
      navigationActions,
      isSavingModel,
      stopAndSettle,
      clearFailedMove,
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
      isDeleting,
      verifyDeletion,
      isDeleted: list.sidebar.isDeleted,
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
      dismissNavigationError: () => intent.report(null),
      selectedThreadId: navigation ? navigation.targetId : loadedThreadId,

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
      isDeleting,
      verifyDeletion,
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
      intent,
      markThreadDirty,
      page,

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
