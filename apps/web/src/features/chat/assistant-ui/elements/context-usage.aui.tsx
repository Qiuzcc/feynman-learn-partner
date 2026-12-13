import { Popover } from '@base-ui/react/popover'
import { CircleGauge } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { DEFAULT_CONTEXT_USAGE_LIMIT } from '@mastra-demo/contracts'
import { compactContext } from '@/features/chat/api'
import { cn } from '@/lib/utils'

import { ContextBreakdown } from './context-breakdown.aui'
import { useContextUsage } from './use-context-usage'

const RING_RADIUS = 11
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

type Tone = 'normal' | 'warning' | 'critical'
type CompactStatus = 'idle' | 'compacting' | 'done' | 'empty'

const toneClass = (tone: Tone): string => {
  if (tone === 'critical') return 'text-destructive'
  if (tone === 'warning') return 'text-amber-500 dark:text-amber-400'
  return 'text-muted-foreground'
}

const usagePercent = (used: number, limit: number): number => {
  if (limit <= 0) return 0
  return Math.min(100, Math.round((used / limit) * 100))
}

const usageTone = (percent: number): Tone => {
  if (percent >= 100) return 'critical'
  if (percent >= 80) return 'warning'
  return 'normal'
}

export type ContextUsageIndicatorProps = {
  resourceId: string
  threadId: string
  contextUsageLimit?: number
}

export function ContextUsageIndicator({
  resourceId,
  threadId,
  contextUsageLimit,
}: ContextUsageIndicatorProps) {
  const { used, messageId } = useContextUsage()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<CompactStatus>('idle')
  const [compactError, setCompactError] = useState<string | null>(null)
  const limit = messageId
    ? (contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT)
    : 0
  const percent = usagePercent(used, limit)
  const tone = usageTone(percent)
  const disabled =
    !messageId || used === 0 || status === 'compacting' || status === 'empty'

  useEffect(() => {
    setStatus('idle')
    setCompactError(null)
  }, [messageId])

  const compact = useCallback(async () => {
    if (!messageId || used === 0 || status === 'compacting') return
    setStatus('compacting')
    setCompactError(null)

    try {
      const result = await compactContext(resourceId, threadId)
      setStatus(result.observed || result.reflected ? 'done' : 'empty')
    } catch (cause) {
      setStatus('idle')
      setCompactError(
        (cause instanceof Error ? cause.message : String(cause)).slice(0, 200),
      )
    }
  }, [messageId, resourceId, status, threadId, used])

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        data-slot="context-usage-trigger"
        data-tone={tone}
        aria-label={`上下文用量：${percent}%`}
        title={`上下文用量：${percent}%`}
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn('relative rounded-full', toneClass(tone))}
          />
        }
      >
        <svg
          data-slot="context-usage-ring"
          viewBox="0 0 28 28"
          className="absolute inset-0 size-full -rotate-90"
          aria-hidden
        >
          <circle
            cx="14"
            cy="14"
            r={RING_RADIUS}
            fill="none"
            strokeWidth={2.5}
            className="stroke-current opacity-20"
          />
          <circle
            cx="14"
            cy="14"
            r={RING_RADIUS}
            fill="none"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray={`${(percent / 100) * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
            className="stroke-current"
          />
        </svg>
        <CircleGauge className="relative size-3.5" aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={8}>
          <Popover.Popup
            data-slot="context-usage-panel"
            className="bg-popover text-popover-foreground w-[344px] rounded-2xl p-4 text-xs shadow-md ring-1 ring-foreground/10 outline-none"
          >
            <ContextBreakdown used={used} limit={limit} />
            {compactError === null ? null : (
              <p role="alert" className="text-destructive mt-3">
                {compactError}
              </p>
            )}
            <div className="border-border mt-4 border-t pt-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="w-full"
                disabled={disabled}
                onClick={() => void compact()}
              >
                {status === 'compacting' ? '正在整理…' : '整理上下文'}
              </Button>
              {status === 'done' ? (
                <p className="text-muted-foreground mt-1.5 text-center">
                  已整理
                </p>
              ) : null}
              {status === 'empty' || (!messageId && used === 0) ? (
                <p className="text-muted-foreground mt-1.5 text-center">
                  暂无可压缩内容
                </p>
              ) : null}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
