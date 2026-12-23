import { documentLimitMessage } from '@/lib/document-error'
import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type {
  KnowledgeDocResumePayload,
  KnowledgeDocRun,
} from '@/lib/http/rpc-types'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { runApi } from '@/features/knowledge-doc/api'
import { ConversationApiError } from '@/lib/http/request'
import { stepsAfterConfirmation } from './knowledge-doc-steps'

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
  issue?: PublicServiceIssue
  error: string | null
  stale: boolean
  starting: boolean
  cancelling: boolean
  cancel: (
    runId: string,
    discardDraft: boolean,
  ) => Promise<KnowledgeDocRun | null>
  start: () => Promise<string | null>
  reload: () => Promise<KnowledgeDocRun[] | null>
  resume: (payload: KnowledgeDocResumePayload) => Promise<void>
  saveDraft: (content: string) => Promise<void>
}

export function isActiveRun(run: KnowledgeDocRun) {
  return (
    run.status === 'running' ||
    run.status === 'suspended' ||
    run.status === 'cancelling'
  )
}

type RunState = {
  action: 'start' | 'resume' | 'cancel' | null
  key: string
  runs: KnowledgeDocRun[]
  loading: boolean
  issue?: PublicServiceIssue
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
  const key = JSON.stringify([
    scope.origin,
    scope.userId,
    scope.epoch,
    threadId,
  ])
  const initial: RunState = {
    key,
    action: null,
    runs: [],
    loading: !!threadId,
    error: null,
    stale: false,
  }
  const [state, setState] = useState(initial)
  if (state.key !== key) setState(initial)

  // A new session is needed even when navigating A → B → A.
  const identity = useMemo(() => ({ key }), [key])
  const current = useRef<typeof identity | null>(identity)
  const session = useRef({
    version: 0,
    busy: false,
    resumed: null as { runId: string; stage: KnowledgeDocRun['stage'] } | null,
  })
  const isCurrent = useCallback(
    () => current.current === identity && !scope.signal.aborted,
    [scope, identity],
  )
  const apply = useCallback(
    (update: (state: RunState) => RunState) => {
      if (isCurrent()) setState(old => (old.key === key ? update(old) : old))
    },
    [isCurrent, key],
  )
  const fail = useCallback(
    (cause: unknown) => {
      const error =
        documentLimitMessage(cause) ??
        (cause instanceof Error ? cause.message : String(cause))
      const issue =
        cause instanceof ConversationApiError ? cause.issue : undefined
      apply(old => ({
        ...old,
        issue,
        error: issue ? null : error,
        loading: false,
      }))
    },
    [apply],
  )

  const run = state.runs.find(isActiveRun) ?? state.runs[0] ?? null
  const runId = run?.runId
  const status = run?.status
  const stage = run?.stage

  const readList = useCallback(async () => {
    if (!threadId || !isCurrent()) return null
    const version = ++session.current.version
    try {
      const runs = await api.listKnowledgeDocRuns(threadId)
      if (!isCurrent() || version !== session.current.version) return null
      const resumed = session.current.resumed
      if (
        resumed &&
        runs.some(
          item =>
            item.runId === resumed.runId &&
            item.status === 'suspended' &&
            item.stage === resumed.stage &&
            !item.blocked &&
            !item.error,
        )
      )
        return null
      apply(old => ({
        ...old,
        runs,
        loading: false,
        error: null,
        stale: false,
      }))
      return runs
    } catch (cause) {
      if (version === session.current.version) fail(cause)
      return null
    }
  }, [api, threadId, isCurrent, apply, fail])

  const reload = useCallback(
    async () => (session.current.busy ? null : readList()),
    [readList],
  )

  useEffect(() => {
    current.current = identity
    const requests = session.current
    requests.busy = false
    requests.resumed = null
    void reload()
    const refresh = () => {
      void reload()
    }
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      requests.version++
      current.current = null
    }
  }, [identity, reload])

  const updateRun = useCallback(
    (next: KnowledgeDocRun, stale = false) => {
      apply(old => ({
        ...old,
        stale,
        error: null,
        loading: false,
        runs: old.runs.map(item => (item.runId === next.runId ? next : item)),
      }))
    },
    [apply],
  )

  useEffect(() => {
    if (
      !runId ||
      !status ||
      !['running', 'suspended', 'cancelling'].includes(status)
    )
      return
    const since = Date.now()
    let active = true
    let polling = false
    const timer = setInterval(
      async () => {
        if (!active || polling || !isCurrent() || session.current.busy) return
        polling = true
        const version = session.current.version
        try {
          const next = await api.getKnowledgeDocRun(runId)
          if (!active || session.current.version !== version) return
          const resumed = session.current.resumed
          if (
            resumed?.runId === runId &&
            next.status === 'suspended' &&
            resumed.stage === next.stage &&
            !next.blocked &&
            !next.error
          )
            return
          updateRun(
            next,
            next.status === 'running' && Date.now() - since > staleAfterMs,
          )
        } catch (cause) {
          if (!active || session.current.version !== version) return
          if (
            cause instanceof ConversationApiError &&
            [403, 404].includes(cause.status)
          ) {
            apply(old => ({
              ...old,
              runs: old.runs.filter(item => item.runId !== runId),
            }))
          } else fail(cause)
        } finally {
          polling = false
        }
      },
      status === 'suspended' ? 5000 : pollIntervalMs,
    )
    const stop = () => {
      active = false
      clearInterval(timer)
    }
    scope.signal.addEventListener('abort', stop, { once: true })
    return () => {
      stop()
      scope.signal.removeEventListener('abort', stop)
    }
  }, [
    scope,
    status,
    runId,
    api,
    apply,
    fail,
    isCurrent,
    pollIntervalMs,
    staleAfterMs,
    updateRun,
  ])

  // Mutations invalidate earlier list and poll responses before awaiting the network.
  const begin = useCallback(
    (action: NonNullable<RunState['action']>) => {
      if (!isCurrent() || session.current.busy) return false
      session.current.busy = true
      session.current.version++
      apply(old => ({ ...old, action, issue: undefined, error: null }))
      return true
    },
    [apply, isCurrent],
  )

  const end = useCallback(() => {
    if (!isCurrent()) return
    session.current.busy = false
    apply(old => ({ ...old, action: null }))
  }, [isCurrent, apply])

  const start = useCallback(async () => {
    if (!threadId || (run && isActiveRun(run)) || !begin('start')) return null
    try {
      const created = await api.startKnowledgeDocRun(threadId)
      if (!isCurrent()) return null
      const next = await api.getKnowledgeDocRun(created.runId)
      apply(old => ({
        ...old,
        loading: false,
        stale: false,
        runs: [next, ...old.runs.filter(item => item.runId !== next.runId)],
      }))
      return isCurrent() ? created.runId : null
    } catch (cause) {
      const runs = await readList()
      if (!runs?.some(isActiveRun)) fail(cause)
      return null
    } finally {
      end()
    }
  }, [api, threadId, run, begin, apply, isCurrent, fail, readList, end])

  const resume = useCallback(
    async (payload: KnowledgeDocResumePayload) => {
      if (!runId || status !== 'suspended' || !begin('resume')) return
      try {
        await api.resumeKnowledgeDocRun(runId, payload)
        if (!isCurrent()) return
        session.current.resumed = { runId, stage: stage ?? null }
        apply(old => ({
          ...old,
          stale: false,
          runs: old.runs.map(item =>
            item.runId === runId
              ? {
                  ...item,
                  status: 'running',
                  blocked: undefined,
                  draft: null,
                  steps: stepsAfterConfirmation(item),
                }
              : item,
          ),
        }))
      } catch (cause) {
        fail(cause)
      } finally {
        end()
      }
    },
    [api, runId, status, stage, begin, isCurrent, apply, fail, end],
  )

  const cancel = useCallback(
    async (id: string, discardDraft: boolean) => {
      if (id !== runId || !begin('cancel')) return null
      try {
        const next = await api.cancelKnowledgeDocRun(id, discardDraft)
        if (!isCurrent()) return null
        updateRun(next)
        return next
      } catch (cause) {
        if (!isCurrent()) return null
        if (
          cause instanceof ConversationApiError &&
          cause.code === 'DRAFT_CONFIRMATION_REQUIRED'
        )
          throw cause
        try {
          const latest = await api.getKnowledgeDocRun(id)
          if (
            latest &&
            (!isActiveRun(latest) || latest.status === 'cancelling')
          ) {
            updateRun(latest)
            return latest
          }
        } catch {
          /* keep the draft and original error */
        }
        fail(cause)
        return null
      } finally {
        end()
      }
    },
    [api, runId, begin, end, fail, updateRun, isCurrent],
  )

  useEffect(() => {
    if (!runId || status !== 'cancelling') return
    let delay = 5000
    let active = true
    const retry = async () => {
      if (!active || !isCurrent()) return
      await cancel(runId, false)
      delay = Math.min(delay * 2, 20000)
      if (active && isCurrent()) timer = setTimeout(retry, delay)
    }
    let timer = setTimeout(retry, delay)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [runId, status, isCurrent, cancel])

  const saveDraft = useCallback(
    async (content: string) => {
      if (
        !runId ||
        status !== 'suspended' ||
        !isCurrent() ||
        session.current.busy
      )
        return
      const version = session.current.version
      try {
        await api.saveKnowledgeDocDraft(runId, content)
      } catch (cause) {
        if (version === session.current.version) fail(cause)
      }
    },
    [api, runId, status, isCurrent, fail],
  )

  return {
    run,
    runs: state.runs,
    loading: state.loading,
    issue: state.issue ?? run?.blocked?.issue,
    error: state.error ?? (run?.status === 'suspended' ? run.error : null),
    stale: state.stale && status === 'running',
    starting: state.action === 'start',
    cancelling: state.action === 'cancel' || status === 'cancelling',
    start,
    reload,
    resume,
    saveDraft,
    cancel,
  }
}
