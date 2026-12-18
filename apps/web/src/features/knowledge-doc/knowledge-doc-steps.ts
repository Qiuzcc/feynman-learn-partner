import type {
  KnowledgeDocRun,
  KnowledgeDocStep,
  KnowledgeDocStepStatus,
} from '@feynman-learn-partner/contracts'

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

const STEP_IDS: KnowledgeDocStep['id'][] = [
  'extract-history',
  'generate-outline',
  'review-outline',
  'generate-document',
  'review-document',
  'save-document',
]

function fallbackSteps(run: KnowledgeDocRun): KnowledgeDocStep[] {
  const done = (count: number): KnowledgeDocStep[] =>
    STEP_IDS.map((id, index) => ({
      id,
      status: index < count ? 'done' : 'pending',
    }))

  if (run.status === 'success') {
    return STEP_IDS.map(id => ({ id, status: 'done' }))
  }
  if (run.status === 'failed') {
    return STEP_IDS.map((id, index) => ({
      id,
      status: index === 0 ? 'failed' : 'pending',
    }))
  }
  if (run.status === 'suspended') {
    const steps = done(run.stage === 'document' ? 4 : 2)
    steps[run.stage === 'document' ? 4 : 2] = {
      id: STEP_IDS[run.stage === 'document' ? 4 : 2],
      status: 'waiting_user',
    }
    return steps
  }
  const running = done(run.stage === 'document' ? 3 : 1)
  running[run.stage === 'document' ? 3 : 1] = {
    id: STEP_IDS[run.stage === 'document' ? 3 : 1],
    status: 'running',
  }
  return running
}

export function resolvedSteps(run: KnowledgeDocRun): KnowledgeDocStep[] {
  return run.steps.length > 0 ? run.steps : fallbackSteps(run)
}

export function activeStatus(run: KnowledgeDocRun): KnowledgeDocStepStatus {
  const steps = resolvedSteps(run)
  return steps[activeStepIndex({ ...run, steps })]?.status ?? 'pending'
}

export function currentStepId(run: KnowledgeDocRun): KnowledgeDocStep['id'] {
  const steps = resolvedSteps(run)
  return steps[activeStepIndex({ ...run, steps })]?.id ?? 'extract-history'
}
