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
    return <CheckIcon className="size-2.5" aria-hidden />
  }
  if (status === 'running') {
    return (
      <span
        className="border-foreground size-2.5 animate-spin rounded-full border border-t-transparent"
        aria-hidden
      />
    )
  }
  if (status === 'waiting_user') {
    return (
      <span
        className="bg-foreground size-1.5 animate-pulse rounded-full"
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
                'bg-border absolute top-[8.5px] left-1/2 h-px w-full',
                step.status === 'done' && 'bg-foreground/40',
              )}
            />
          ) : null}
          <span
            className={cn(
              // eslint-disable-next-line better-tailwindcss/no-restricted-classes -- 高密度步骤序号保留 10px
              'bg-background relative z-1 grid size-[18px] place-items-center rounded-full border text-2xs',
              step.status === 'done' &&
                'border-foreground bg-foreground text-background',
              step.status === 'failed' && 'border-destructive text-destructive',
              (step.status === 'running' || step.status === 'waiting_user') &&
                'border-foreground',
              step.status === 'pending' && 'border-border',
            )}
          >
            <StepDot status={step.status} />
          </span>
          <span
            className={cn(
              'text-muted-foreground text-caption leading-tight whitespace-nowrap',
              index === active && 'text-foreground font-semibold',
            )}
          >
            {STEP_LABELS[step.id]}
          </span>
        </div>
      ))}
    </div>
  )
}
