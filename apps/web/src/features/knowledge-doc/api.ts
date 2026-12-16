import type {
  KnowledgeDocResumePayload,
  KnowledgeDocRun,
} from '@feynman-learn-partner/contracts'

import { request } from '@/lib/request'

export async function startKnowledgeDocRun(
  resourceId: string,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<{ runId: string }> {
  return request<{ runId: string }>(
    '/knowledge-docs/runs',
    { method: 'POST', body: JSON.stringify({ resourceId, threadId }) },
    fetchImpl,
  )
}

export async function listKnowledgeDocRuns(
  resourceId: string,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<KnowledgeDocRun[]> {
  const params = new URLSearchParams({ resourceId, threadId })
  const result = await request<{ runs: KnowledgeDocRun[] }>(
    `/knowledge-docs/runs?${params}`,
    { method: 'GET' },
    fetchImpl,
  )
  return result.runs
}

export async function getKnowledgeDocRun(
  resourceId: string,
  runId: string,
  fetchImpl?: typeof fetch,
): Promise<KnowledgeDocRun> {
  const result = await request<{ run: KnowledgeDocRun }>(
    `/knowledge-docs/runs/${encodeURIComponent(runId)}?resourceId=${encodeURIComponent(resourceId)}`,
    { method: 'GET' },
    fetchImpl,
  )
  return result.run
}

export async function resumeKnowledgeDocRun(
  resourceId: string,
  runId: string,
  payload: KnowledgeDocResumePayload,
  fetchImpl?: typeof fetch,
): Promise<{ runId: string }> {
  return request<{ runId: string }>(
    `/knowledge-docs/runs/${encodeURIComponent(runId)}/resume`,
    {
      method: 'POST',
      body: JSON.stringify({ resourceId, ...payload }),
    },
    fetchImpl,
  )
}

export async function saveKnowledgeDocDraft(
  resourceId: string,
  runId: string,
  content: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  await request<void>(
    `/knowledge-docs/runs/${encodeURIComponent(runId)}/draft`,
    {
      method: 'PATCH',
      body: JSON.stringify({ resourceId, content }),
    },
    fetchImpl,
  )
}
