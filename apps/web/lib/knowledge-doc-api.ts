import { request } from './api'

export type KnowledgeDocStepStatus =
  'pending' | 'running' | 'waiting_user' | 'done' | 'failed'

export type KnowledgeDocStep = {
  id:
    | 'extract-history'
    | 'generate-outline'
    | 'review-outline'
    | 'generate-document'
    | 'review-document'
    | 'save-document'
  status: KnowledgeDocStepStatus
}

export type KnowledgeDocRun = {
  runId: string
  threadId: string
  status: 'running' | 'suspended' | 'success' | 'failed'
  stage: 'outline' | 'document' | 'saved' | null
  outline: string | null
  document: string | null
  title: string | null
  draft: string | null
  result: { filePath: string; fileName: string } | null
  error: string | null
  anchorMessageId: string | null
  // false 表示该 run 早于锚点方案创建（payload 中没有 anchor 字段），对话区不应渲染。
  hasAnchor: boolean
  steps: KnowledgeDocStep[]
  stats: { messageCount: number | null; sourceCount: number }
}

export type KnowledgeDocResumePayload = {
  outline?: string
  document?: string
}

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

export async function revealKnowledgeDocRun(
  resourceId: string,
  runId: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  await request<void>(
    `/knowledge-docs/runs/${encodeURIComponent(runId)}/reveal`,
    {
      method: 'POST',
      body: JSON.stringify({ resourceId }),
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
