import { useQuery, useQueryClient } from '@tanstack/react-query'
import { runOptions, beforeResume, RunSession } from './run-query'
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

const emptyRuns: KnowledgeDocRun[] = []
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
  action: 'save' | 'start' | 'resume' | 'cancel' | null
  key: string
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
    error: null,
    stale: false,
  }
  const [state, setState] = useState(initial)
  if (state.key !== key) setState(initial)

  // A new session is needed even when navigating A → B → A.
  const session = useMemo(() => new RunSession(key), [key])
  const current = useRef<typeof session | null>(session)
  const client = useQueryClient()
  const options = useMemo(
    () => runOptions(scope, threadId, session, client),
    [scope, threadId, session, client],
  )
  const query = useQuery(options)
  const runs = query.data ?? emptyRuns
  const isCurrent = useCallback(
    () => current.current === session && !scope.signal.aborted,
    [scope, session],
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
      }))
    },
    [apply],
  )

  const run = runs.find(isActiveRun) ?? runs[0] ?? null
  const runId = run?.runId
  const status = run?.status
  const stage = run?.stage

  const readList = useCallback(async () => {
    if (!threadId || !isCurrent()) return null
    try {
      const latest = await client.fetchQuery(options)
      return isCurrent() ? latest : null
    } catch {
      return null
    }
  }, [client, options, threadId, isCurrent])
  const reload = useCallback(
    async () => (session.busy ? null : readList()),
    [session, readList],
  )

  useEffect(() => {
    current.current = session
    return () => {
      session.invalidate()
      current.current = null
    }
  }, [session])

  const [updatedAt, setUpdatedAt] = useState(query.dataUpdatedAt)
  if (updatedAt !== query.dataUpdatedAt) {
    setUpdatedAt(query.dataUpdatedAt)
    if (state.key === key && (state.issue || state.error))
      setState({ ...state, error: null, issue: undefined })
  }

  const patchRuns = useCallback(
    (
      update: (items: KnowledgeDocRun[]) => KnowledgeDocRun[],
      stale = false,
    ) => {
      if (!isCurrent()) return
      client.setQueryData(options.queryKey, old => update(old ?? []))
      apply(old =>
        old.stale === stale && !old.error && !old.issue
          ? old
          : { ...old, stale, error: null, issue: undefined },
      )
    },
    [isCurrent, client, options, apply],
  )
  const updateRun = useCallback(
    (next: KnowledgeDocRun, stale = false) => {
      patchRuns(
        items => items.map(item => (item.runId === next.runId ? next : item)),
        stale,
      )
    },
    [patchRuns],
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
        if (
          !active ||
          polling ||
          !isCurrent() ||
          session.busy ||
          client.isFetching({ queryKey: options.queryKey })
        )
          return
        polling = true
        const version = session.version
        try {
          const next = await api.getKnowledgeDocRun(runId)
          if (!active || session.version !== version) return
          if (beforeResume(next, session.resumed)) return
          updateRun(
            next,
            next.status === 'running' && Date.now() - since > staleAfterMs,
          )
        } catch (cause) {
          if (!active || session.version !== version) return
          if (
            cause instanceof ConversationApiError &&
            [403, 404].includes(cause.status)
          ) {
            patchRuns(items => items.filter(item => item.runId !== runId))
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
    patchRuns,
    client,
    options,
    session,
    fail,
    isCurrent,
    pollIntervalMs,
    staleAfterMs,
    updateRun,
  ])

  // Mutations invalidate earlier list and poll responses before awaiting the network.
  const begin = useCallback(
    (action: NonNullable<RunState['action']>) => {
      if (!isCurrent() || session.busy) return false
      session.begin()
      void client.cancelQueries({ queryKey: options.queryKey, exact: true })
      apply(old => ({ ...old, action, issue: undefined, error: null }))
      return true
    },
    [apply, isCurrent, session, client, options],
  )

  const end = useCallback(() => {
    if (!isCurrent()) return
    session.end()
    apply(old => ({ ...old, action: null }))
  }, [isCurrent, apply, session])

  const start = useCallback(async () => {
    if (!threadId || (run && isActiveRun(run)) || !begin('start')) return null
    try {
      const created = await api.startKnowledgeDocRun(threadId)
      if (!isCurrent()) return null
      const next = await api.getKnowledgeDocRun(created.runId)
      patchRuns(items => [
        next,
        ...items.filter(item => item.runId !== next.runId),
      ])
      return isCurrent() ? created.runId : null
    } catch (cause) {
      const runs = await readList()
      if (!runs?.some(isActiveRun)) fail(cause)
      return null
    } finally {
      end()
    }
  }, [api, threadId, run, begin, patchRuns, isCurrent, fail, readList, end])

  const resume = useCallback(
    async (payload: KnowledgeDocResumePayload) => {
      if (!runId || status !== 'suspended' || !begin('resume')) return
      try {
        await api.resumeKnowledgeDocRun(runId, payload)
        if (!isCurrent()) return
        session.markResumed(runId, stage ?? null)
        patchRuns(items =>
          items.map(item =>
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
        )
      } catch (cause) {
        fail(cause)
      } finally {
        end()
      }
    },
    [
      api,
      runId,
      status,
      stage,
      begin,
      isCurrent,
      patchRuns,
      session,
      fail,
      end,
    ],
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
      if (!runId || status !== 'suspended' || !begin('save')) return
      try {
        await api.saveKnowledgeDocDraft(runId, content)
        patchRuns(items =>
          items.map(item =>
            item.runId === runId &&
            item.stage === stage &&
            item.status === 'suspended'
              ? { ...item, draft: content }
              : item,
          ),
        )
      } catch (cause) {
        fail(cause)
      } finally {
        end()
      }
    },
    [api, runId, status, stage, begin, patchRuns, fail, end],
  )
  const listIssue =
    query.error instanceof ConversationApiError ? query.error.issue : undefined
  const listError =
    query.error && !listIssue
      ? (documentLimitMessage(query.error) ?? query.error.message)
      : null

  return {
    run,
    runs,
    loading: !!threadId && query.isPending,
    issue: state.issue ?? listIssue ?? run?.blocked?.issue,
    error:
      state.error ??
      listError ??
      (run?.status === 'suspended' ? run.error : null),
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
