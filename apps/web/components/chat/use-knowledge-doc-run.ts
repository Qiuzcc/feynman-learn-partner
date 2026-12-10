'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  getKnowledgeDocRun,
  listKnowledgeDocRuns,
  resumeKnowledgeDocRun,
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
  loading: boolean
  error: string | null
  stale: boolean
  start: () => Promise<void>
  resume: (payload: KnowledgeDocResumePayload) => Promise<void>
  saveDraft: (content: string) => Promise<void>
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function useKnowledgeDocRun({
  resourceId,
  threadId,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
}: UseKnowledgeDocRunOptions): UseKnowledgeDocRunResult {
  const [run, setRun] = useState<KnowledgeDocRun | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState(false)

  const identityRef = useRef({ resourceId, threadId })
  const runningSinceRef = useRef<number | null>(null)

  useEffect(() => {
    identityRef.current = { resourceId, threadId }
    let active = true
    setLoading(true)
    setError(null)
    setRun(null)
    setStale(false)
    runningSinceRef.current = null

    listKnowledgeDocRuns(resourceId, threadId)
      .then(runs => {
        if (!active) return
        setRun(runs[0] ?? null)
        setLoading(false)
      })
      .catch(cause => {
        if (!active) return
        setError(errorMessage(cause))
        setLoading(false)
      })

    return () => {
      active = false
    }
  }, [resourceId, threadId])

  const runId = run?.runId
  const status = run?.status

  useEffect(() => {
    if (status !== 'running' || !runId) {
      runningSinceRef.current = null
      setStale(false)
      return
    }

    runningSinceRef.current ??= Date.now()
    let active = true
    const timer = setInterval(() => {
      getKnowledgeDocRun(resourceId, runId)
        .then(next => {
          if (!active) return
          setRun(next)
          setStale(
            next.status === 'running' &&
              Date.now() - (runningSinceRef.current ?? Date.now()) >
                staleAfterMs,
          )
        })
        .catch(cause => {
          if (active) setError(errorMessage(cause))
        })
    }, pollIntervalMs)

    return () => {
      active = false
      clearInterval(timer)
    }
  }, [resourceId, threadId, runId, status, pollIntervalMs, staleAfterMs])

  const isCurrent = useCallback(
    (resource: string, thread: string) =>
      identityRef.current.resourceId === resource &&
      identityRef.current.threadId === thread,
    [],
  )

  const start = useCallback(async () => {
    setError(null)
    try {
      const { runId: created } = await startKnowledgeDocRun(resourceId, threadId)
      const next = await getKnowledgeDocRun(resourceId, created)
      if (isCurrent(resourceId, threadId)) setRun(next)
    } catch (cause) {
      if (isCurrent(resourceId, threadId)) setError(errorMessage(cause))
    }
  }, [resourceId, threadId, isCurrent])

  const resume = useCallback(
    async (payload: KnowledgeDocResumePayload) => {
      if (!runId) return
      setError(null)
      try {
        await resumeKnowledgeDocRun(resourceId, runId, payload)
        const next = await getKnowledgeDocRun(resourceId, runId)
        if (isCurrent(resourceId, threadId)) setRun(next)
      } catch (cause) {
        if (isCurrent(resourceId, threadId)) setError(errorMessage(cause))
      }
    },
    [resourceId, threadId, runId, isCurrent],
  )

  const saveDraft = useCallback(
    async (content: string) => {
      if (!runId) return
      try {
        await saveKnowledgeDocDraft(resourceId, runId, content)
      } catch (cause) {
        if (isCurrent(resourceId, threadId)) setError(errorMessage(cause))
      }
    },
    [resourceId, threadId, runId, isCurrent],
  )

  return { run, loading, error, stale, start, resume, saveDraft }
}