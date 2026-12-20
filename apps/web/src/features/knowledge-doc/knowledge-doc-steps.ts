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

function stepsAt(
  activeId: KnowledgeDocStep['id'],
  status: KnowledgeDocStepStatus,
): KnowledgeDocStep[] {
  const active = STEP_IDS.indexOf(activeId)
  return STEP_IDS.map((id, index) => ({
    id,
    status: index < active ? 'done' : index === active ? status : 'pending',
  }))
}

export function resolvedSteps(run: KnowledgeDocRun): KnowledgeDocStep[] {
  if (run.steps.length > 0) return run.steps
  if (run.status === 'success') return stepsAt('save-document', 'done')
  if (run.status === 'failed') return stepsAt('extract-history', 'failed')
  const document = run.stage === 'document'
  if (run.status === 'suspended') {
    return stepsAt(
      document ? 'review-document' : 'review-outline',
      'waiting_user',
    )
  }
  return stepsAt(document ? 'generate-document' : 'generate-outline', 'running')
}

export function stepsAfterConfirmation(
  run: KnowledgeDocRun,
): KnowledgeDocStep[] {
  return stepsAt(
    run.stage === 'outline' ? 'generate-document' : 'save-document',
    'running',
  )
}

export function activeStatus(run: KnowledgeDocRun): KnowledgeDocStepStatus {
  const steps = resolvedSteps(run)
  return steps[activeStepIndex({ ...run, steps })]?.status ?? 'pending'
}

export function currentStepId(run: KnowledgeDocRun): KnowledgeDocStep['id'] {
  const steps = resolvedSteps(run)
  return steps[activeStepIndex({ ...run, steps })]?.id ?? 'extract-history'
}
