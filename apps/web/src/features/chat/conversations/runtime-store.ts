import type { AssistantRuntime } from '@assistant-ui/react'
import { createStore } from 'zustand/vanilla'
import type { ConversationMessagesPage } from '@/lib/http/rpc-types'

import type { HistoryPage } from '../messages/history-page'

export type ChatRuntimeRecord = {
  runtimeKey: string
  threadId: string
  runtime: AssistantRuntime | null
  isRunning: boolean
  hasMessages?: boolean
  initialMessages: ConversationMessagesPage['messages']
  initialPage: HistoryPage
}

export type ChatRuntimeRegistry = {
  records: ChatRuntimeRecord[]
  activeRuntimeKey: string | null
  runningRuntimeKeys: string[]
  runningThreadIds: string[]
  runningCount: number
  canStartRun: boolean
  getRuntimeForThread: (threadId: string) => ChatRuntimeRecord | null
  isRuntimeActive: (runtimeKey: string) => boolean
  activateRuntime: (record: ChatRuntimeRecord) => void
  setActiveRuntimeKey: (runtimeKey: string) => void
  attachRuntime: (runtimeKey: string, runtime: AssistantRuntime) => () => void
  updateRuntimeRunning: (runtimeKey: string, isRunning: boolean) => void
  updateRuntimeHasMessages?: (runtimeKey: string, hasMessages: boolean) => void
  updateRuntimeThread: (runtimeKey: string, threadId: string) => void
  detachRuntime: (runtimeKey: string) => void
  detachAll: () => void
  tryReserveRun: (runtimeKey: string, threadId: string) => boolean
  releaseRun: (runtimeKey: string) => void
}

export const MAX_CONCURRENT_RUNS = 3
type State = ChatRuntimeRegistry & { reservations: ReadonlyMap<string, string> }

function snapshot(
  records: ChatRuntimeRecord[],
  activeRuntimeKey: string | null,
  reservations: ReadonlyMap<string, string>,
) {
  const running = records.filter(record => record.isRunning)
  const runningRuntimeKeys = [
    ...new Set([...running.map(r => r.runtimeKey), ...reservations.keys()]),
  ]
  const runningThreadIds = [
    ...new Set([...running.map(r => r.threadId), ...reservations.values()]),
  ]
  const runningCount = runningRuntimeKeys.length
  return {
    records,
    activeRuntimeKey,
    reservations,
    runningRuntimeKeys,
    runningThreadIds,
    runningCount,
    canStartRun: runningCount < MAX_CONCURRENT_RUNS,
  }
}

export function createRuntimeStore(signal?: AbortSignal) {
  const store = createStore<State>((set, get) => {
    const bindings = new Map<string, { runtime: AssistantRuntime }>()
    function without(key: string) {
      const reservations = new Map(get().reservations)
      reservations.delete(key)
      return reservations
    }
    function commit(
      nextRecords: ChatRuntimeRecord[],
      activeRuntimeKey: string | null,
      reservations = get().reservations,
    ) {
      if (signal?.aborted) return
      const retained = nextRecords.filter(
        r =>
          r.runtimeKey === activeRuntimeKey ||
          r.isRunning ||
          reservations.has(r.runtimeKey),
      )
      for (const key of bindings.keys())
        if (!retained.some(r => r.runtimeKey === key)) bindings.delete(key)
      set(snapshot(retained, activeRuntimeKey, reservations))
    }
    const getRuntimeForThread = (threadId: string) =>
      get().records.find(record => record.threadId === threadId) ?? null

    const isRuntimeActive = (runtimeKey: string) =>
      get().activeRuntimeKey === runtimeKey

    const activateRuntime = (record: ChatRuntimeRecord) => {
      const existing = get().records.find(
        item => item.runtimeKey === record.runtimeKey,
      )
      const nextRecord = existing
        ? {
            ...record,
            runtime: existing.runtime,
            isRunning: existing.isRunning,
            hasMessages:
              existing.hasMessages ??
              record.hasMessages ??
              record.initialMessages.length > 0,
          }
        : {
            ...record,
            hasMessages:
              record.hasMessages ?? record.initialMessages.length > 0,
          }
      commit(
        [
          ...get().records.filter(
            item => item.runtimeKey !== record.runtimeKey,
          ),
          nextRecord,
        ],
        record.runtimeKey,
      )
    }

    const setActiveRuntimeKey = (runtimeKey: string) => {
      commit(get().records, runtimeKey)
    }

    const attachRuntime = (runtimeKey: string, runtime: AssistantRuntime) => {
      const current = get().records.find(
        record => record.runtimeKey === runtimeKey,
      )
      if (!current || signal?.aborted) return () => {}
      const previous = bindings.get(runtimeKey)
      const binding = { runtime }
      bindings.set(runtimeKey, binding)
      if (current.isRunning && previous && previous.runtime !== runtime)
        previous.runtime.thread.cancelRun()
      const state = runtime.thread.getState()
      const isRunning = state.isRunning
      const hasMessages = (state.messages?.length ?? 0) > 0
      const reservations = isRunning ? without(runtimeKey) : get().reservations
      commit(
        get().records.map(record =>
          record.runtimeKey === runtimeKey
            ? { ...record, runtime, isRunning, hasMessages }
            : record,
        ),
        get().activeRuntimeKey,
        reservations,
      )
      // 保留本轮重绑的机会，期间 Scope 仍能同步取消生成。
      return () => {
        queueMicrotask(() => {
          if (bindings.get(runtimeKey) !== binding) return
          bindings.delete(runtimeKey)
          const running = get().records.some(
            r => r.runtimeKey === runtimeKey && r.isRunning,
          )
          commit(
            get().records.map(r =>
              r.runtimeKey === runtimeKey
                ? { ...r, runtime: null, isRunning: false }
                : r,
            ),
            get().activeRuntimeKey,
          )
          if (running) runtime.thread.cancelRun()
        })
      }
    }

    const updateRuntimeRunning = (runtimeKey: string, isRunning: boolean) => {
      const current = get().records.find(
        record => record.runtimeKey === runtimeKey,
      )
      if (!current || current.isRunning === isRunning) return
      const reservations = without(runtimeKey)
      commit(
        get().records.map(record =>
          record.runtimeKey === runtimeKey ? { ...record, isRunning } : record,
        ),
        get().activeRuntimeKey,
        reservations,
      )
    }

    const updateRuntimeHasMessages = (
      runtimeKey: string,
      hasMessages: boolean,
    ) => {
      const current = get().records.find(
        record => record.runtimeKey === runtimeKey,
      )
      if (!current || current.hasMessages === hasMessages) return
      commit(
        get().records.map(record =>
          record.runtimeKey === runtimeKey
            ? { ...record, hasMessages }
            : record,
        ),
        get().activeRuntimeKey,
      )
    }

    const updateRuntimeThread = (runtimeKey: string, threadId: string) => {
      const reservations = new Map(get().reservations)
      if (reservations.has(runtimeKey)) reservations.set(runtimeKey, threadId)
      commit(
        get().records.map(record =>
          record.runtimeKey === runtimeKey ? { ...record, threadId } : record,
        ),
        get().activeRuntimeKey,
        reservations,
      )
    }

    const detachRuntime = (runtimeKey: string) => {
      const reservations = without(runtimeKey)
      commit(
        get().records.filter(record => record.runtimeKey !== runtimeKey),
        get().activeRuntimeKey === runtimeKey ? null : get().activeRuntimeKey,
        reservations,
      )
    }

    function detachAll() {
      const running = new Set(
        get()
          .records.filter(r => r.isRunning)
          .map(r => r.runtime),
      )
      bindings.clear()
      set(snapshot([], null, new Map()))
      for (const runtime of running) runtime?.thread.cancelRun()
    }
    function tryReserveRun(key: string, threadId: string) {
      if (signal?.aborted) return false
      const state = get()
      if (state.runningRuntimeKeys.includes(key)) return true
      if (!state.canStartRun) return false
      set(
        snapshot(
          state.records,
          state.activeRuntimeKey,
          new Map(state.reservations).set(key, threadId),
        ),
      )
      return true
    }
    function releaseRun(key: string) {
      if (get().reservations.has(key))
        commit(get().records, get().activeRuntimeKey, without(key))
    }
    return {
      ...snapshot([], null, new Map()),
      getRuntimeForThread,
      isRuntimeActive,
      activateRuntime,
      setActiveRuntimeKey,
      attachRuntime,
      updateRuntimeRunning,
      updateRuntimeHasMessages,
      updateRuntimeThread,
      detachRuntime,
      detachAll,
      tryReserveRun,
      releaseRun,
    }
  })
  // StrictMode may immediately remount the same store after effect cleanup.
  let lifetime: symbol | null = null
  function mount() {
    const { detachAll } = store.getInitialState()
    const token = Symbol()
    lifetime = token
    const release = () => {
      queueMicrotask(() => {
        if (lifetime === token) detachAll()
      })
    }
    if (signal?.aborted) release()
    else signal?.addEventListener('abort', detachAll, { once: true })
    return () => {
      signal?.removeEventListener('abort', detachAll)
      release()
    }
  }
  return Object.assign(store, { mount })
}
