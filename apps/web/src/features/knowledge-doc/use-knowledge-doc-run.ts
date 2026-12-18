import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type {
  KnowledgeDocResumePayload,
  KnowledgeDocRun,
} from '@feynman-learn-partner/contracts'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { runApi } from '@/features/knowledge-doc/api'
import { ConversationApiError } from '@/lib/http/request'

const DEFAULT_POLL_INTERVAL_MS = 1_500
const DEFAULT_STALE_AFTER_MS = 120_000

export type UseKnowledgeDocRunOptions = {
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
  start: () => Promise<string | null>
  reload: () => Promise<KnowledgeDocRun[] | null>
  resume: (payload: KnowledgeDocResumePayload) => Promise<void>
  saveDraft: (content: string) => Promise<void>
}

type RunState = {
  key: string
  runs: KnowledgeDocRun[]
  loading: boolean
  error: string | null
  stale: boolean
}

export function useKnowledgeDocRun({
  threadId,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
}: UseKnowledgeDocRunOptions): UseKnowledgeDocRunResult {
  const scope = useWorkspaceScope()
  const api = useMemo(() => runApi(scope), [scope])
  const key = JSON.stringify([scope.origin, scope.userId, scope.epoch, threadId])
  const initial: RunState = { key, runs: [], loading: !!threadId, error: null, stale: false }
  const [state, setState] = useState(initial)
  if (state.key !== key) setState(initial)

  const currentKey = useRef<string | null>(key)
  const acceptedResume = useRef<{ runId: string; stage: string } | null>(null)
  const isCurrent = useCallback(() => !scope.signal.aborted && currentKey.current === key, [key, scope])
  const apply = useCallback((update: (current: RunState) => RunState) => {
    if (!isCurrent()) return
    setState(current => current.key === key ? update(current) : current)
  }, [isCurrent, key])
  const fail = useCallback((cause: unknown) => {
    const error = cause instanceof Error ? cause.message : String(cause)
    apply(current => ({ ...current, error, loading: false }))
  }, [apply])

  const reload = useCallback(async () => {
    if (!threadId || !isCurrent()) return null
    return api.listKnowledgeDocRuns(threadId)
      .then(runs => {
        if (!isCurrent()) return null
        apply(current => ({ ...current, runs, loading: false, error: null, stale: false }))
        return runs
      })
      .catch(cause => {
        fail(cause)
        // null 表示刷新失败；调用方不能把它当成“没有 run”。
        return null
      })
  }, [threadId, isCurrent, api, apply, fail])

  useEffect(() => {
    currentKey.current = key
    void reload()
    return () => { currentKey.current = null; acceptedResume.current = null }
  }, [key, reload])

  const runId = state.runs[0]?.runId
  const status = state.runs[0]?.status
  useEffect(() => {
    if (status !== 'running' || !runId || !isCurrent()) return
    const since = Date.now()
    let active = true
    let polling = false
    const timer = setInterval(async () => {
      if (polling || !active || !isCurrent()) return
      polling = true
      try {
        const next = await api.getKnowledgeDocRun(runId)
        if (!active) return
        apply(current => current.runs[0]?.runId !== runId ? current : {
          ...current,
          runs: [next, ...current.runs.slice(1)].map(run =>
            run.runId === runId && acceptedResume.current?.runId === runId &&
            acceptedResume.current.stage === current.runs[0]?.stage &&
            next.status === 'suspended' && run.stage === current.runs[0]?.stage
              ? { ...run, status: 'running' as const }
              : run,
          ),
          stale: next.status === 'running' && Date.now() - since > staleAfterMs,
          error: null,
        })
      } catch (cause) {
        if (!active) return
        if (cause instanceof ConversationApiError && [403, 404].includes(cause.status)) {
          apply(current => ({ ...current, runs: current.runs.filter(item => item.runId !== runId) }))
        } else fail(cause)
      } finally {
        polling = false
      }
    }, pollIntervalMs)
    const stop = () => {
      active = false
      clearInterval(timer)
    }
    scope.signal.addEventListener('abort', stop, { once: true })
    return () => {
      stop()
      scope.signal.removeEventListener('abort', stop)
    }
  }, [scope, status, runId, api, apply, fail, isCurrent, pollIntervalMs, staleAfterMs])

  const refreshRun = useCallback(async (id: string) => {
    if (!isCurrent()) return
    const next = await api.getKnowledgeDocRun(id)
    apply(current => ({
      ...current,
      runs: [next, ...current.runs.filter(item => item.runId !== next.runId)],
      stale: false,
      error: null,
    }))
  }, [api, apply, isCurrent])

  const start = useCallback(async () => {
    if (!threadId || !isCurrent()) return null
    try {
      const created = await api.startKnowledgeDocRun(threadId)
      await refreshRun(created.runId)
      return isCurrent() ? created.runId : null
    } catch (cause) {
      fail(cause)
      return null
    }
  }, [api, threadId, isCurrent, refreshRun, fail])

  const resume = useCallback(async (payload: KnowledgeDocResumePayload) => {
    if (!runId || !isCurrent()) return
    try {
      await api.resumeKnowledgeDocRun(runId, payload)
      acceptedResume.current = { runId, stage: state.runs[0]?.stage ?? '' }
      apply(current => ({
        ...current,
        runs: current.runs.map(run =>
          run.runId === runId ? { ...run, status: 'running', error: null } : run,
        ),
        stale: false,
        error: null,
      }))
    } catch (cause) {
      fail(cause)
    }
  }, [api, runId, state.runs, isCurrent, apply, fail])

  const saveDraft = useCallback(async (content: string) => {
    if (!runId || !isCurrent()) return
    try {
      await api.saveKnowledgeDocDraft(runId, content)
    } catch (cause) {
      fail(cause)
    }
  }, [api, runId, isCurrent, fail])

  return {
    run: state.runs[0] ?? null,
    runs: state.runs,
    loading: state.loading,
    error: state.error,
    stale: state.stale && status === 'running',
    start,
    reload,
    resume,
    saveDraft,
  }
}
