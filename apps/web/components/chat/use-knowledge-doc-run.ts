'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  getKnowledgeDocRun,
  listKnowledgeDocRuns,
  resumeKnowledgeDocRun,
  revealKnowledgeDocRun,
  saveKnowledgeDocDraft,
  startKnowledgeDocRun,
  type KnowledgeDocResumePayload,
  type KnowledgeDocRun,
} from '@/lib/knowledge-doc-api'

const DEFAULT_POLL_INTERVAL_MS = 1_500
const DEFAULT_STALE_AFTER_MS = 120_000

export type UseKnowledgeDocRunOptions = {
  resourceId: string
  threadId: string
  pollIntervalMs?: number
  staleAfterMs?: number
}

export type UseKnowledgeDocRunResult = {
  run: KnowledgeDocRun | null
  runs: KnowledgeDocRun[]
  loading: boolean
  error: string | null
  stale: boolean
  start: () => Promise<void>
  reload: () => Promise<KnowledgeDocRun[] | null>
  resume: (payload: KnowledgeDocResumePayload) => Promise<void>
  saveDraft: (content: string) => Promise<void>
  reveal: (runId: string) => Promise<void>
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

type RunState = {
  key: string
  runs: KnowledgeDocRun[]
  loading: boolean
  error: string | null
  stale: boolean
}

export function useKnowledgeDocRun({
  resourceId,
  threadId,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
}: UseKnowledgeDocRunOptions): UseKnowledgeDocRunResult {
  const identityKey = `${resourceId}:${threadId}`
  const [state, setState] = useState<RunState>({
    key: identityKey,
    runs: [],
    loading: true,
    error: null,
    stale: false,
  })

  // 切换会话时在 render 阶段重置，避免 effect 内同步 setState 级联渲染。
  if (state.key !== identityKey) {
    setState({
      key: identityKey,
      runs: [],
      loading: true,
      error: null,
      stale: false,
    })
  }

  const identityRef = useRef({ resourceId, threadId })
  const runningSinceRef = useRef<number | null>(null)
  const runningRunIdRef = useRef<string | null>(null)

  useEffect(() => {
    identityRef.current = { resourceId, threadId }
    if (!threadId) {
      setState(current => ({
        ...current,
        runs: [],
        loading: false,
        error: null,
      }))
      return
    }
    let active = true

    const apply = (update: (current: RunState) => RunState) => {
      if (!active) return
      setState(current =>
        current.key === identityKey ? update(current) : current,
      )
    }

    listKnowledgeDocRuns(resourceId, threadId)
      .then(runs => {
        apply(current => ({
          ...current,
          runs,
          loading: false,
        }))
      })
      .catch(cause => {
        apply(current => ({
          ...current,
          loading: false,
          error: errorMessage(cause),
        }))
      })

    return () => {
      active = false
    }
  }, [resourceId, threadId, identityKey])

  const runId = state.runs[0]?.runId
  const status = state.runs[0]?.status

  useEffect(() => {
    if (status !== 'running' || !runId) {
      runningSinceRef.current = null
      runningRunIdRef.current = null
      return
    }

    // 新 run（如 stale 重试）重置计时基线，避免沿用旧 run 的起始时间。
    if (runningRunIdRef.current !== runId) {
      runningRunIdRef.current = runId
      runningSinceRef.current = Date.now()
    }
    runningSinceRef.current ??= Date.now()
    let active = true
    const timer = setInterval(() => {
      getKnowledgeDocRun(resourceId, runId)
        .then(next => {
          if (!active) return
          setState(current => {
            if (current.key !== identityKey) return current
            const runs = current.runs.some(item => item.runId === next.runId)
              ? current.runs.map(item =>
                  item.runId === next.runId ? next : item,
                )
              : [next, ...current.runs]
            return {
              ...current,
              runs,
              stale:
                next.status === 'running' &&
                Date.now() - (runningSinceRef.current ?? Date.now()) >
                  staleAfterMs,
            }
          })
        })
        .catch(cause => {
          if (!active) return
          setState(current =>
            current.key === identityKey
              ? { ...current, error: errorMessage(cause) }
              : current,
          )
        })
    }, pollIntervalMs)

    return () => {
      active = false
      clearInterval(timer)
    }
  }, [
    resourceId,
    threadId,
    identityKey,
    runId,
    status,
    pollIntervalMs,
    staleAfterMs,
  ])

  const isCurrent = useCallback(
    (resource: string, thread: string) =>
      identityRef.current.resourceId === resource &&
      identityRef.current.threadId === thread,
    [],
  )

  const start = useCallback(async () => {
    setState(current => ({ ...current, error: null }))
    try {
      const { runId: created } = await startKnowledgeDocRun(
        resourceId,
        threadId,
      )
      const next = await getKnowledgeDocRun(resourceId, created)
      if (isCurrent(resourceId, threadId)) {
        setState(current =>
          current.key === identityKey
            ? {
                ...current,
                runs: [
                  next,
                  ...current.runs.filter(item => item.runId !== next.runId),
                ],
                stale: false,
              }
            : current,
        )
      }
    } catch (cause) {
      if (isCurrent(resourceId, threadId)) {
        setState(current =>
          current.key === identityKey
            ? { ...current, error: errorMessage(cause) }
            : current,
        )
      }
    }
  }, [resourceId, threadId, identityKey, isCurrent])

  const resume = useCallback(
    async (payload: KnowledgeDocResumePayload) => {
      if (!runId) return
      setState(current => ({ ...current, error: null }))
      try {
        await resumeKnowledgeDocRun(resourceId, runId, payload)
        const next = await getKnowledgeDocRun(resourceId, runId)
        if (isCurrent(resourceId, threadId)) {
          setState(current =>
            current.key === identityKey
              ? {
                  ...current,
                  runs: current.runs.some(item => item.runId === next.runId)
                    ? current.runs.map(item =>
                        item.runId === next.runId ? next : item,
                      )
                    : [next, ...current.runs],
                }
              : current,
          )
        }
      } catch (cause) {
        if (isCurrent(resourceId, threadId)) {
          setState(current =>
            current.key === identityKey
              ? { ...current, error: errorMessage(cause) }
              : current,
          )
        }
      }
    },
    [resourceId, threadId, identityKey, runId, isCurrent],
  )

  const saveDraft = useCallback(
    async (content: string) => {
      if (!runId) return
      try {
        await saveKnowledgeDocDraft(resourceId, runId, content)
      } catch (cause) {
        if (isCurrent(resourceId, threadId)) {
          setState(current =>
            current.key === identityKey
              ? { ...current, error: errorMessage(cause) }
              : current,
          )
        }
      }
    },
    [resourceId, threadId, identityKey, runId, isCurrent],
  )

  const reveal = useCallback(
    async (targetRunId: string) => {
      setState(current => ({ ...current, error: null }))
      try {
        await revealKnowledgeDocRun(resourceId, targetRunId)
      } catch (cause) {
        if (isCurrent(resourceId, threadId)) {
          setState(current =>
            current.key === identityKey
              ? { ...current, error: errorMessage(cause) }
              : current,
          )
        }
      }
    },
    [resourceId, threadId, identityKey, isCurrent],
  )

  const reload = useCallback(async () => {
    setState(current => ({ ...current, error: null }))
    try {
      const runs = await listKnowledgeDocRuns(resourceId, threadId)
      if (isCurrent(resourceId, threadId)) {
        setState(current =>
          current.key === identityKey
            ? { ...current, runs, loading: false }
            : current,
        )
      }
      return runs
    } catch (cause) {
      if (isCurrent(resourceId, threadId)) {
        setState(current =>
          current.key === identityKey
            ? { ...current, error: errorMessage(cause) }
            : current,
        )
      }
      // null 表示刷新失败；调用方不能把它当成“没有 run”。
      return null
    }
  }, [resourceId, threadId, identityKey, isCurrent])

  return {
    run: state.runs[0] ?? null,
    runs: state.runs,
    loading: state.loading,
    error: state.error,
    stale: state.stale && state.runs[0]?.status === 'running',
    start,
    reload,
    resume,
    saveDraft,
    reveal,
  }
}
