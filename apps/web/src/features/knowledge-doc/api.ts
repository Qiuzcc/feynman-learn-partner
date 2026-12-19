import type {
  KnowledgeDocResumePayload,
  KnowledgeDocRun,
} from '@feynman-learn-partner/contracts'

import { request } from '@/lib/http/request'
import type { Scope } from '@/lib/workspace'
import { workspaceFetch } from '@/lib/http/workspace-fetch'

export function runApi(scope: Scope) {
  function send<T>(path: string, init: RequestInit, fetchImpl?: typeof fetch) {
    return request<T>(
      `/knowledge-docs/runs${path}`,
      init,
      workspaceFetch(scope, fetchImpl),
      scope.origin,
    )
  }

  return {
    startKnowledgeDocRun(threadId: string, fetchImpl?: typeof fetch) {
      return send<{ runId: string }>(
        '',
        {
          method: 'POST',
          body: JSON.stringify({ threadId }),
        },
        fetchImpl,
      )
    },
    async listKnowledgeDocRuns(threadId: string, fetchImpl?: typeof fetch) {
      const result = await send<{ runs: KnowledgeDocRun[] }>(
        `?${new URLSearchParams({ threadId })}`,
        { method: 'GET' },
        fetchImpl,
      )
      return result.runs
    },
    async getKnowledgeDocRun(runId: string, fetchImpl?: typeof fetch) {
      const result = await send<{ run: KnowledgeDocRun }>(
        `/${encodeURIComponent(runId)}`,
        { method: 'GET' },
        fetchImpl,
      )
      return result.run
    },
    async cancelKnowledgeDocRun(
      runId: string,
      discardDraft: boolean,
      fetchImpl?: typeof fetch,
    ) {
      const { run } = await send<{ run: KnowledgeDocRun }>(
        `/${encodeURIComponent(runId)}/cancel`,
        { method: 'POST', body: JSON.stringify({ discardDraft }) },
        fetchImpl,
      )
      return run
    },
    resumeKnowledgeDocRun(
      runId: string,
      payload: KnowledgeDocResumePayload,
      fetchImpl?: typeof fetch,
    ) {
      return send<{ runId: string }>(
        `/${encodeURIComponent(runId)}/resume`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        fetchImpl,
      )
    },
    saveKnowledgeDocDraft(
      runId: string,
      content: string,
      fetchImpl?: typeof fetch,
    ) {
      return send<void>(
        `/${encodeURIComponent(runId)}/draft`,
        {
          method: 'PATCH',
          body: JSON.stringify({ content }),
        },
        fetchImpl,
      )
    },
  }
}
