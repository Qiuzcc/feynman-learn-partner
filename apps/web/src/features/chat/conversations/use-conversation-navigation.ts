import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useRouter } from '@tanstack/react-router'

import type {
  ConversationDTO,
  ConversationMessagesPage,
} from '@/lib/http/rpc-types'

import {
  CONVERSATION_MESSAGES_PAGE_SIZE,
  getConversationMessages,
} from '@/features/chat/conversations/api'

import type { Scope } from '@/lib/workspace'
import {
  clearPositionIfMatches,
  readPosition,
  writePosition,
} from '@/lib/storage/workspace-storage'
import { ConversationApiError } from '@/lib/http/request'

import type { Navigation, Ticket } from './use-navigation-intent'
import { activeThreadWrite } from './organization-writes'
import { errorMessage } from './conversation-error'
import { parseChatThreadId, decodePathname } from './conversation-path'
import type {
  ConversationControls,
  DraftControls,
} from './conversation-controls'
import { DRAFT_THREAD_ID } from './conversations-context'
async function loadReadableHistory(
  scope: Scope,
  threadId: string,
  signal: AbortSignal,
) {
  try {
    return await getConversationMessages(scope, threadId, {
      limit: CONVERSATION_MESSAGES_PAGE_SIZE,
      signal,
    })
  } catch (cause) {
    if (
      cause instanceof ConversationApiError &&
      [403, 404].includes(cause.status)
    ) {
      return null
    }
    throw cause
  }
}

export function useConversationNavigation(
  {
    scope,
    pathname,
    loadedThreadId,
    intent,
    issue,
    getLoadedId,
    setPage,
    setLoadedThreadId,
    clearDirty,

    registry,
    list,

    setError,
  }: ConversationControls,
  openDraft: DraftControls['openDraft'],
) {
  const router = useRouter()
  const { activateRuntime, getRuntimeForThread, setActiveRuntimeKey } = registry
  const { upsert, refresh, resolveConversation } = list
  const [loading, setLoading] = useState(true)
  const initialLoadRef = useRef<Promise<void> | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const applyConversation = useCallback(
    (
      conversation: ConversationDTO,
      nextPage: ConversationMessagesPage,
      runtimeKey = conversation.id,
    ) => {
      scope.signal.throwIfAborted()
      upsert(conversation)
      activateRuntime({
        runtimeKey,
        threadId: conversation.id,
        runtime: null,
        isRunning: false,
        initialMessages: nextPage.messages,
        initialPage: {
          hasMore: nextPage.hasMore,
          nextCursor: nextPage.nextCursor,
        },
      })
      setPage(nextPage)
      setLoadedThreadId(conversation.id)
      writePosition(scope, 'thread', conversation.id)
      clearDirty(conversation.id)
    },
    [activateRuntime, scope, upsert, setLoadedThreadId, setPage, clearDirty],
  )

  const { snapshot, isDeleted, reconcile, removeRow } = list.sidebar
  const unavailable = useCallback(
    (id: string) => isDeleted(id) || activeThreadWrite(scope, id) === 'delete',
    [scope, isDeleted],
  )
  const routeId = useCallback(
    () => parseChatThreadId(decodePathname(router.state.location.pathname)),
    [router],
  )
  const internal = useRef<{ id: string; sequence: number } | null>(null)
  const changeRoute = useCallback(
    async (id: string, replace: boolean, ticket: Ticket) => {
      if (!intent.current(ticket.sequence) || routeId() === id) return
      const request = { id, sequence: ticket.sequence }
      internal.current = request
      try {
        await router.navigate({
          to: '/chat/$threadId',
          params: { threadId: id },
          // A deferred navigation can start building its location after a
          // newer choice has committed. Stop before it mutates history.
          state: () => {
            scope.signal.throwIfAborted()
            ticket.signal.throwIfAborted()
            return {}
          },
          replace,
        })
        if (intent.current(ticket.sequence) && routeId() !== id)
          throw Error('无法打开会话')
      } finally {
        if (internal.current === request) internal.current = null
      }
    },
    [router, intent, routeId, scope],
  )

  const commit = useCallback(
    async (
      ticket: Ticket,
      id: string,
      replace: boolean,
      page?: ConversationMessagesPage,
    ) => {
      const seq = ticket.sequence
      if (!intent.current(seq) || unavailable(id)) return false
      intent.advance(seq, 'committing', id)
      await changeRoute(id, replace, ticket)
      if (!intent.current(seq) || unavailable(id)) return false
      const existing = getRuntimeForThread(id)
      if (existing) {
        setActiveRuntimeKey(existing.runtimeKey)
        setPage({ ...existing.initialPage, messages: existing.initialMessages })
        setLoadedThreadId(id)
        writePosition(scope, 'thread', id)
      } else {
        const row = snapshot().byId.get(id)
        if (!row || !page) throw Error('会话已不可用')
        applyConversation(row.conversation, page)
      }
      issue({ id, operation: 'fork', message: '' })
      return true
    },
    [
      intent,
      changeRoute,
      unavailable,
      getRuntimeForThread,
      setActiveRuntimeKey,
      setPage,
      setLoadedThreadId,
      scope,
      snapshot,
      issue,
      applyConversation,
    ],
  )

  const loadTarget = useCallback(
    async (ticket: Ticket, id: string, replace: boolean) => {
      if (!intent.current(ticket.sequence)) return false
      if (getRuntimeForThread(id)) return commit(ticket, id, replace)
      intent.advance(ticket.sequence, 'loading-history', id)
      const conversation = await resolveConversation(id)
      if (!intent.current(ticket.sequence)) return false
      if (!conversation) return null
      const page = await loadReadableHistory(scope, id, ticket.signal)
      if (!intent.current(ticket.sequence)) return false
      if (!page) {
        // Only a current history read with a definitive 403/404 can evict this row.
        removeRow(id)
        clearPositionIfMatches(scope, 'thread', id)
        clearDirty(id)
        return null
      }
      return commit(ticket, id, replace, page)
    },
    [
      commit,
      intent,
      getRuntimeForThread,
      resolveConversation,
      scope,
      removeRow,
      clearDirty,
    ],
  )

  useEffect(() => {
    if (scope.signal.aborted || initialLoadRef.current) return
    const urlId = parseChatThreadId(pathname)
    const ticket = intent.begin('startup', urlId, 'loading-history')
    const valid = () => intent.current(ticket.sequence)
    initialLoadRef.current = (async () => {
      const stored = readPosition(scope, 'thread')
      const available = await refresh().catch(async error => {
        if (!valid() || urlId === DRAFT_THREAD_ID) return null
        const id = urlId ?? stored
        if (!id || !(await resolveConversation(id))) throw error
        return null
      })
      if (!valid() || (!urlId && pathname !== '/')) return
      if (urlId === DRAFT_THREAD_ID) return openDraft(true)
      for (const id of new Set([urlId, stored, available?.latestThreadId])) {
        if (!id) continue
        const target = await resolveConversation(id)
        if (!valid()) return
        if (!target) continue
        const ok = await loadTarget(ticket, id, true)
        if (valid() && ok === null) openDraft(true)
        return
      }
      if (valid()) openDraft(true)
    })()
      .catch(cause => {
        if (!valid()) return
        setLoadFailed(true)
        setError(errorMessage(cause))
      })
      .finally(() => {
        if (!scope.signal.aborted) setLoading(false)
        intent.finish(ticket.sequence)
      })
  }, [
    attempt,
    scope,
    pathname,
    refresh,
    resolveConversation,
    intent,
    loadTarget,
    openDraft,
    setError,
  ])

  const recoverSelection = useCallback(
    async (
      excluded: ReadonlySet<string>,
      failed?: { id: string; message: string },
    ) => {
      if (scope.signal.aborted || !routeId()) return
      const ticket = intent.begin('delete', null, 'resolving-next')
      const valid = () => intent.current(ticket.sequence)
      try {
        const state = await reconcile().catch(() => snapshot())
        if (!valid()) return
        const rows = [...state.byId.values()]
          .map(r => r.conversation)
          .sort(
            (a, b) =>
              b.updatedAt.localeCompare(a.updatedAt) ||
              b.id.localeCompare(a.id),
          )
        for (const id of new Set([
          state.latestThreadId,
          ...rows.map(r => r.id),
        ])) {
          if (!id || unavailable(id) || excluded.has(id)) continue
          try {
            const ok = await loadTarget(ticket, id, true)
            if (!valid()) return
            if (ok) {
              if (failed) intent.report(failed)
              return
            }
          } catch (error) {
            if (!valid()) return
            await changeRoute(id, true, ticket).catch(() => {})
            if (valid()) intent.report({ id, message: errorMessage(error) })
            return
          }
        }
        if (valid()) openDraft(true)
      } finally {
        intent.finish(ticket.sequence)
      }
    },
    [
      scope,
      routeId,
      intent,
      reconcile,
      snapshot,
      unavailable,
      loadTarget,
      changeRoute,
      openDraft,
    ],
  )

  const beforeDelete = useCallback(
    (id: string) => {
      if (intent.read()?.targetId !== id) return
      intent.invalidate()
      const fallback = getLoadedId()
      if (!fallback && routeId()) {
        // If this was the last candidate, keep the mask until deletion settles.
        // A confirmed removal starts its own recovery and supersedes this ticket.
        const version = intent.sequence()
        return () => {
          if (
            scope.signal.aborted ||
            intent.sequence() !== version ||
            getLoadedId() ||
            !routeId() ||
            isDeleted(id)
          )
            return
          const ticket = intent.begin('delete', id, 'committing')
          void changeRoute(id, true, ticket)
            .catch(() => {})
            .finally(() => {
              if (!intent.current(ticket.sequence)) return
              intent.report({ id, message: '会话加载已中断，请重试' })
              intent.finish(ticket.sequence)
            })
        }
      }
      if (fallback && routeId() === id && id !== fallback) {
        const ticket = intent.begin('delete', fallback, 'committing')
        void changeRoute(fallback, true, ticket)
          .catch(error => {
            if (intent.current(ticket.sequence))
              intent.report({ id: fallback, message: errorMessage(error) })
          })
          .finally(() => intent.finish(ticket.sequence))
      }
    },
    [intent, routeId, getLoadedId, changeRoute, isDeleted, scope],
  )
  const onRemoved = useCallback(
    (id: string) => {
      if (getLoadedId() === id) {
        setLoadedThreadId(null)
        setPage({ messages: [], hasMore: false, nextCursor: null })
      }
      if (!getLoadedId() && !intent.read() && routeId()) {
        void recoverSelection(new Set([id]))
      } else void reconcile().catch(() => {})
    },
    [
      getLoadedId,
      setLoadedThreadId,
      setPage,
      intent,
      routeId,
      recoverSelection,
      reconcile,
    ],
  )

  const inFlight = useRef<{
    sequence: number
    promise: Promise<boolean>
  } | null>(null)
  const select = useCallback(
    (id: string, source: Navigation['source'] = 'select'): Promise<boolean> => {
      if (scope.signal.aborted) return Promise.resolve(false)
      if (unavailable(id)) {
        const current = getLoadedId()
        if (source === 'url' && !current) void recoverSelection(new Set([id]))
        if (source === 'url' && current && current !== id)
          void router.navigate({
            to: '/chat/$threadId',
            params: { threadId: current },
            replace: true,
          })
        return Promise.resolve(false)
      }
      const active = intent.read()
      if (
        !active &&
        id === getLoadedId() &&
        routeId() === id &&
        getRuntimeForThread(id)
      )
        return Promise.resolve(true)
      if (
        active?.targetId === id &&
        inFlight.current?.sequence === active.sequence
      )
        return inFlight.current.promise
      const ticket = intent.begin(
        source,
        id,
        getRuntimeForThread(id) ? 'committing' : 'loading-history',
      )
      setError(null)
      setLoadFailed(false)
      setLoading(false)
      const promise = (async () => {
        let message = '会话已不可用'
        try {
          const ok = await loadTarget(ticket, id, source === 'url')
          if (ok !== null) return ok
        } catch (cause) {
          message = errorMessage(cause)
        }
        if (!intent.current(ticket.sequence)) return false
        const fallback = getLoadedId()
        if (fallback && fallback !== id && getRuntimeForThread(fallback)) {
          if (routeId() !== null && routeId() !== fallback) {
            await changeRoute(fallback, true, ticket).catch(() => {})
          }
          if (intent.current(ticket.sequence)) {
            if (fallback !== DRAFT_THREAD_ID)
              writePosition(scope, 'thread', fallback)
            intent.report({ id, message })
          }
        } else if (!fallback && routeId() === id && !unavailable(id)) {
          // A failed retry on the recovery URL stays on that URL. A new
          // selection, not a repeated list refresh, chooses another thread.
          intent.report({ id, message })
        } else if (!fallback && routeId()) {
          await recoverSelection(new Set([id]), { id, message })
        } else openDraft(true)
        return false
      })().finally(() => {
        intent.finish(ticket.sequence)
        if (inFlight.current?.sequence === ticket.sequence)
          inFlight.current = null
      })
      inFlight.current = { sequence: ticket.sequence, promise }
      return promise
    },
    [
      intent,
      scope,
      getLoadedId,
      unavailable,
      router,
      recoverSelection,
      routeId,
      openDraft,
      loadTarget,
      setError,
      changeRoute,
      getRuntimeForThread,
    ],
  )

  useLayoutEffect(
    () =>
      router.subscribe('onBeforeNavigate', event => {
        const id = parseChatThreadId(decodePathname(event.toLocation.pathname))
        if (
          internal.current?.id === id &&
          intent.current(internal.current.sequence)
        )
          return
        if (event.fromLocation?.pathname !== event.toLocation.pathname)
          intent.invalidate()
      }),
    [router, intent],
  )

  const lastPath = useRef(pathname)
  useLayoutEffect(() => {
    if (lastPath.current === pathname || scope.signal.aborted) return
    lastPath.current = pathname
    const id = parseChatThreadId(pathname)
    if (!id || id === loadedThreadId || intent.read()?.targetId === id) return
    if (id === DRAFT_THREAD_ID) openDraft()
    else void select(id, 'url')
  }, [pathname, scope, loadedThreadId, intent, select, openDraft])

  const offerFork = useCallback(
    (
      sourceId: string,
      sequence: number,
      result: import('@/lib/http/rpc-types').ForkConversationResponse,
    ) => {
      if (
        scope.signal.aborted ||
        intent.sequence() !== sequence ||
        intent.read() ||
        routeId() !== sourceId ||
        getLoadedId() !== sourceId
      )
        return
      const id = result.conversation.id
      const ticket = intent.begin('fork', id, 'committing')
      void commit(ticket, id, false, {
        messages: result.messages,
        hasMore: false,
        nextCursor: null,
      })
        .catch(() => {
          if (intent.current(ticket.sequence))
            issue({
              id,
              operation: 'fork',
              message: '分支已创建，可从会话列表打开',
              action: 'open-fork',
              targetId: id,
            })
        })
        .finally(() => intent.finish(ticket.sequence))
    },
    [scope, intent, routeId, getLoadedId, commit, issue],
  )

  const retry = useCallback(() => {
    initialLoadRef.current = null
    setError(null)
    setLoading(true)
    setLoadFailed(false)
    setAttempt(value => value + 1)
  }, [setError])
  return {
    beforeDelete,
    onRemoved,
    recoverSelection,
    offerFork,
    sequence: intent.sequence,
    select,
    applyConversation,
    loading,
    loadFailed,
    retry,
  }
}
