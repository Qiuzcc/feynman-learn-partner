import { CircleGauge } from 'lucide-react'

import { cn } from '@/lib/utils'

export function formatTokenCount(value: number): string {
  if (value >= 1_000_000) {
    return `${Number((value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1))}M`
  }
  if (value >= 1_000) {
    return `${Number((value / 1_000).toFixed(value >= 10_000 ? 0 : 1))}K`
  }
  return String(value)
}

export type ContextBreakdownProps = {
  used: number
  limit: number
  className?: string
}

export function ContextBreakdown({
  used,
  limit,
  className,
}: ContextBreakdownProps) {
  const percent =
    limit <= 0 ? 0 : Math.min(100, Math.round((used / limit) * 100))
  const tone =
    percent >= 100 ? 'critical' : percent >= 80 ? 'warning' : 'normal'

  return (
    <div data-slot="context-breakdown" className={cn('w-full', className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <span className="bg-primary-soft text-primary flex size-9 items-center justify-center rounded-[10px]">
            <CircleGauge className="size-[18px]" aria-hidden />
          </span>
          <div>
            <h3 className="text-[15px] font-semibold">上下文用量</h3>
            <p className="text-muted-foreground mt-0.5 text-xs">
              当前会话预计占用
            </p>
          </div>
        </div>
        <div className="text-right">
          <span
            data-slot="context-usage-percent"
            className={cn(
              'block text-[26px] leading-none font-semibold tracking-[-0.04em] tabular-nums',
              tone === 'critical' && 'text-destructive',
              tone === 'warning' && 'text-amber-500 dark:text-amber-400',
            )}
          >
            {percent}%
          </span>
          <span className="text-muted-foreground mt-1.5 block text-xs tabular-nums">
            {formatTokenCount(used)} / {formatTokenCount(limit)}
          </span>
        </div>
      </div>
      <div
        data-slot="context-usage-bar"
        className="bg-muted mt-4 h-[7px] w-full overflow-hidden rounded-full"
      >
        <div
          role="meter"
          aria-label="上下文用量"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${formatTokenCount(used)} / ${formatTokenCount(limit)}`}
          className={cn(
            'h-full rounded-full transition-[width] duration-150',
            tone === 'critical' && 'bg-destructive',
            tone === 'warning' && 'bg-amber-500',
            tone === 'normal' && 'bg-foreground/70',
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  )
}
