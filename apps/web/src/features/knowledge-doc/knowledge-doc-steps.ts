import type { KnowledgeDocRun, KnowledgeDocStep } from '@feynman-learn-partner/contracts'

export const STEP_LABELS: Record<KnowledgeDocStep['id'], string> = {
  'extract-history': '提取会话',
  'generate-outline': '生成大纲',
  'review-outline': '确认大纲',
  'generate-document': '生成正文',
  'review-document': '确认正文',
  'save-document': '保存文档',
}

export function stageKey(run: KnowledgeDocRun | null): string | null {
  if (!run || run.status !== 'suspended') return null
  return `${run.runId}:${run.stage}`
}

export function activeStepIndex(run: KnowledgeDocRun): number {
  const active = run.steps.findIndex(
    step =>
      step.status === 'running' ||
      step.status === 'waiting_user' ||
      step.status === 'failed',
  )
  if (active >= 0) return active

  const lastDone = run.steps.reduce(
    (found, step, index) => (step.status === 'done' ? index : found),
    -1,
  )
  return lastDone >= 0 ? lastDone : 0
}
