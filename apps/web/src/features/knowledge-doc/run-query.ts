import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { KnowledgeDocRun } from '@/lib/http/rpc-types'
import type { Scope } from '@/lib/workspace'
import { runApi } from './api'

export const runKey = (threadId: string) =>
  ['knowledge-doc', 'runs', threadId] as const

export class RunSession {
  constructor(readonly key: string) {}
  version = 0
  busy = false
  resumed: { runId: string; stage: KnowledgeDocRun['stage'] } | null = null
  begin() {
    this.busy = true
    this.version++
  }
  end() {
    this.busy = false
  }
  markResumed(runId: string, stage: KnowledgeDocRun['stage']) {
    this.resumed = { runId, stage }
  }
  invalidate() {
    this.version++
  }
}

export function beforeResume(
  run: KnowledgeDocRun,
  resumed: RunSession['resumed'],
) {
  return (
    resumed?.runId === run.runId &&
    run.status === 'suspended' &&
    resumed.stage === run.stage &&
    !run.blocked &&
    !run.error
  )
}

export function runOptions(
  scope: Scope,
  threadId: string,
  session: RunSession,
  client: QueryClient,
) {
  const queryKey = runKey(threadId)
  return queryOptions({
    queryKey,
    enabled: !!threadId && !scope.signal.aborted,
    staleTime: 0,
    refetchOnWindowFocus: () => !session.busy,
    queryFn: async ({ signal }) => {
      session.invalidate()
      const runs = await runApi({
        ...scope,
        signal: AbortSignal.any([scope.signal, signal]),
      }).listKnowledgeDocRuns(threadId)
      signal.throwIfAborted()
      scope.signal.throwIfAborted()
      if (
        session.resumed &&
        runs.some(run => beforeResume(run, session.resumed))
      ) {
        return client.getQueryData<KnowledgeDocRun[]>(queryKey) ?? runs
      }
      return runs
    },
  })
}
