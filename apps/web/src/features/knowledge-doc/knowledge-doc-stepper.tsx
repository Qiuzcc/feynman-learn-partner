import { CheckIcon, TriangleAlertIcon } from 'lucide-react'

import type {
  KnowledgeDocRun,
  KnowledgeDocStepStatus,
} from '@feynman-learn-partner/contracts'

import {
  STEP_LABELS,
  resolvedSteps,
  activeStepIndex,
} from '@/features/knowledge-doc/knowledge-doc-steps'
import { cn } from '@/lib/utils'

function StepDot({ status }: { status: KnowledgeDocStepStatus }) {
  if (status === 'done') {
    return <CheckIcon className="size-3" aria-hidden />
  }
  if (status === 'running') {
    return (
      <span
        className="border-primary size-2.5 animate-spin rounded-full border border-t-transparent"
        aria-hidden
      />
    )
  }
  if (status === 'waiting_user') {
    return (
      <span
        className="bg-primary size-1.5 animate-pulse rounded-full"
        aria-hidden
      />
    )
  }
  if (status === 'failed') {
    return (
      <TriangleAlertIcon className="text-destructive size-2.5" aria-hidden />
    )
  }
  return null
}

export function Stepper({ run }: { run: KnowledgeDocRun }) {
  const steps = resolvedSteps(run)
  const active = activeStepIndex({ ...run, steps })

  return (
    <div className="mt-3 grid grid-cols-6" aria-hidden={false}>
      {steps.map((step, index) => (
        <div
          key={step.id}
          data-testid="kd-step"
          data-status={step.status}
          className="relative flex flex-col items-center gap-1.5"
        >
          {index < steps.length - 1 ? (
            <span
              aria-hidden
              className={cn(
                'bg-muted-foreground/25 absolute top-2.5 left-1/2 h-px w-full -translate-y-1/2',
                step.status === 'done' && 'bg-primary/50',
              )}
            />
          ) : null}
          <span
            className={cn(
              'bg-card relative z-1 grid size-5 place-items-center rounded-full border',
              step.status === 'done' &&
                'border-primary bg-primary text-primary-foreground',
              step.status === 'failed' && 'border-destructive text-destructive',
              (step.status === 'running' || step.status === 'waiting_user') &&
                'border-primary bg-primary-soft',
              step.status === 'pending' && 'border-muted-foreground/35',
            )}
          >
            <StepDot status={step.status} />
          </span>
          <span
            className={cn(
              'text-muted-foreground text-center text-caption text-balance @min-[501px]:px-1 @min-[501px]:text-meta @max-[346px]:w-[2em]',
              index === active && 'text-primary font-medium',
              step.status === 'failed' && 'text-destructive',
            )}
          >
            {STEP_LABELS[step.id]}
          </span>
        </div>
      ))}
    </div>
  )
}
