import type { AssistantRuntime } from '@assistant-ui/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { UIMessage } from 'ai'

import type { HistoryPage } from '../messages/history-page'

export const MAX_CONCURRENT_RUNS = 3
export const RUN_LIMIT_MESSAGE = `已有 ${MAX_CONCURRENT_RUNS} 个会话正在生成，请稍候`

export type ChatRuntimeRecord = {
  runtimeKey: string
  threadId: string
  runtime: AssistantRuntime | null
  isRunning: boolean
  hasMessages?: boolean
  initialMessages: UIMessage[]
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

export function useChatRuntimeRegistry(
  signal?: AbortSignal,
): ChatRuntimeRegistry {
  const [records, setRecords] = useState<ChatRuntimeRecord[]>([])
  const [activeRuntimeKey, setActiveRuntimeKeyState] = useState<string | null>(
    null,
  )
  const [reservations, setReservations] = useState<Array<[string, string]>>([])
  const recordsRef = useRef<ChatRuntimeRecord[]>([])
  const activeRuntimeKeyRef = useRef<string | null>(null)
  const reservationsRef = useRef(new Map<string, string>())

  const bindings = useRef(new Map<string, { runtime: AssistantRuntime }>())
  const lifetime = useRef<symbol | null>(null)

  const commit = useCallback(
    (nextRecords: ChatRuntimeRecord[], activeRuntimeKey: string | null) => {
      if (signal?.aborted) return
      const retained = nextRecords.filter(
        record =>
          record.runtimeKey === activeRuntimeKey ||
          record.isRunning ||
          reservationsRef.current.has(record.runtimeKey),
      )
      for (const key of bindings.current.keys()) {
        if (!retained.some(record => record.runtimeKey === key))
          bindings.current.delete(key)
      }
      recordsRef.current = retained
      activeRuntimeKeyRef.current = activeRuntimeKey
      setActiveRuntimeKeyState(activeRuntimeKey)
      setReservations([...reservationsRef.current])
      setRecords(retained)
    },
    [signal],
  )

  const getRuntimeForThread = useCallback(
    (threadId: string) =>
      recordsRef.current.find(record => record.threadId === threadId) ?? null,
    [],
  )

  const isRuntimeActive = useCallback(
    (runtimeKey: string) => activeRuntimeKeyRef.current === runtimeKey,
    [],
  )

  const activateRuntime = useCallback(
    (record: ChatRuntimeRecord) => {
      const existing = recordsRef.current.find(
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
          ...recordsRef.current.filter(
            item => item.runtimeKey !== record.runtimeKey,
          ),
          nextRecord,
        ],
        record.runtimeKey,
      )
    },
    [commit],
  )

  const setActiveRuntimeKey = useCallback(
    (runtimeKey: string) => {
      commit(recordsRef.current, runtimeKey)
    },
    [commit],
  )

  const attachRuntime = useCallback(
    (runtimeKey: string, runtime: AssistantRuntime) => {
      const current = recordsRef.current.find(
        record => record.runtimeKey === runtimeKey,
      )
      if (!current || signal?.aborted) return () => {}
      const previous = bindings.current.get(runtimeKey)
      const binding = { runtime }
      bindings.current.set(runtimeKey, binding)
      if (current.isRunning && previous && previous.runtime !== runtime)
        previous.runtime.thread.cancelRun()
      const state = runtime.thread.getState()
      const isRunning = state.isRunning
      const hasMessages = (state.messages?.length ?? 0) > 0
      if (isRunning) reservationsRef.current.delete(runtimeKey)
      commit(
        recordsRef.current.map(record =>
          record.runtimeKey === runtimeKey
            ? { ...record, runtime, isRunning, hasMessages }
            : record,
        ),
        activeRuntimeKeyRef.current,
      )
      // 保留本轮重绑的机会，期间 Scope 仍能同步取消生成。
      return () => {
        queueMicrotask(() => {
          if (bindings.current.get(runtimeKey) !== binding) return
          bindings.current.delete(runtimeKey)
          const running = recordsRef.current.some(
            r => r.runtimeKey === runtimeKey && r.isRunning,
          )
          commit(
            recordsRef.current.map(r =>
              r.runtimeKey === runtimeKey
                ? { ...r, runtime: null, isRunning: false }
                : r,
            ),
            activeRuntimeKeyRef.current,
          )
          if (running) runtime.thread.cancelRun()
        })
      }
    },
    [commit, signal],
  )

  const updateRuntimeRunning = useCallback(
    (runtimeKey: string, isRunning: boolean) => {
      const current = recordsRef.current.find(
        record => record.runtimeKey === runtimeKey,
      )
      if (!current || current.isRunning === isRunning) return
      reservationsRef.current.delete(runtimeKey)
      commit(
        recordsRef.current.map(record =>
          record.runtimeKey === runtimeKey ? { ...record, isRunning } : record,
        ),
        activeRuntimeKeyRef.current,
      )
    },
    [commit],
  )

  const updateRuntimeHasMessages = useCallback(
    (runtimeKey: string, hasMessages: boolean) => {
      const current = recordsRef.current.find(
        record => record.runtimeKey === runtimeKey,
      )
      if (!current || current.hasMessages === hasMessages) return
      commit(
        recordsRef.current.map(record =>
          record.runtimeKey === runtimeKey
            ? { ...record, hasMessages }
            : record,
        ),
        activeRuntimeKeyRef.current,
      )
    },
    [commit],
  )

  const updateRuntimeThread = useCallback(
    (runtimeKey: string, threadId: string) => {
      if (reservationsRef.current.has(runtimeKey)) {
        reservationsRef.current.set(runtimeKey, threadId)
      }
      commit(
        recordsRef.current.map(record =>
          record.runtimeKey === runtimeKey ? { ...record, threadId } : record,
        ),
        activeRuntimeKeyRef.current,
      )
    },
    [commit],
  )

  const detachRuntime = useCallback(
    (runtimeKey: string) => {
      reservationsRef.current.delete(runtimeKey)
      commit(
        recordsRef.current.filter(record => record.runtimeKey !== runtimeKey),
        activeRuntimeKeyRef.current,
      )
    },
    [commit],
  )

  const detachAll = useCallback(() => {
    const running = new Set(
      recordsRef.current.filter(r => r.isRunning).map(r => r.runtime),
    )
    bindings.current.clear()
    reservationsRef.current.clear()
    recordsRef.current = []
    activeRuntimeKeyRef.current = null
    setActiveRuntimeKeyState(null)
    setReservations([])
    setRecords([])
    for (const runtime of running) runtime?.thread.cancelRun()
  }, [])

  useEffect(() => {
    const token = Symbol()
    lifetime.current = token
    const release = () => {
      queueMicrotask(() => {
        if (lifetime.current === token) detachAll()
      })
    }
    if (signal?.aborted) release()
    else signal?.addEventListener('abort', detachAll, { once: true })
    return () => {
      signal?.removeEventListener('abort', detachAll)
      release()
    }
  }, [signal, detachAll])

  const tryReserveRun = useCallback(
    (runtimeKey: string, threadId: string) => {
      if (signal?.aborted) return false
      const alreadyReserved = reservationsRef.current.has(runtimeKey)
      const alreadyRunning = recordsRef.current.some(
        record => record.runtimeKey === runtimeKey && record.isRunning,
      )
      if (alreadyReserved || alreadyRunning) return true
      const runningKeys = new Set(
        recordsRef.current
          .filter(record => record.isRunning)
          .map(record => record.runtimeKey),
      )
      for (const key of reservationsRef.current.keys()) runningKeys.add(key)
      if (runningKeys.size >= MAX_CONCURRENT_RUNS) return false
      reservationsRef.current.set(runtimeKey, threadId)
      setReservations([...reservationsRef.current])
      setRecords([...recordsRef.current])
      return true
    },
    [signal],
  )

  const releaseRun = useCallback(
    (runtimeKey: string) => {
      if (!reservationsRef.current.delete(runtimeKey)) return
      commit(recordsRef.current, activeRuntimeKeyRef.current)
    },
    [commit],
  )

  const runningRuntimeKeys = useMemo(() => {
    const keys = records
      .filter(record => record.isRunning)
      .map(record => record.runtimeKey)
    for (const [key] of reservations) {
      if (!keys.includes(key)) keys.push(key)
    }
    return keys
  }, [records, reservations])

  const runningThreadIds = useMemo(() => {
    const ids = records
      .filter(record => record.isRunning)
      .map(record => record.threadId)
    for (const [, threadId] of reservations) {
      if (!ids.includes(threadId)) ids.push(threadId)
    }
    return ids
  }, [records, reservations])

  return useMemo(
    () => ({
      records,
      activeRuntimeKey,
      runningRuntimeKeys,
      runningThreadIds,
      runningCount: runningRuntimeKeys.length,
      canStartRun: runningRuntimeKeys.length < MAX_CONCURRENT_RUNS,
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
    }),
    [
      activateRuntime,
      activeRuntimeKey,
      attachRuntime,
      detachAll,
      detachRuntime,
      getRuntimeForThread,
      isRuntimeActive,
      records,
      releaseRun,
      runningRuntimeKeys,
      runningThreadIds,
      setActiveRuntimeKey,
      tryReserveRun,
      updateRuntimeRunning,
      updateRuntimeHasMessages,
      updateRuntimeThread,
    ],
  )
}
