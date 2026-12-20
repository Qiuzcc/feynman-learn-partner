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

export function usagePercent(used: number, limit: number) {
  if (limit <= 0) return 0
  const percent = (used / limit) * 100
  return percent < 1 ? percent : Math.min(100, Math.round(percent))
}

export function usageTone(percent: number) {
  if (percent >= 100) return 'critical'
  if (percent >= 80) return 'warning'
  return 'normal'
}

export function formatUsagePercent(percent: number) {
  return percent > 0 && percent < 1 ? '<1%' : `${percent}%`
}

export type ContextBreakdownProps = {
  used: number
  limit: number
  estimated?: boolean
  className?: string
}

export function ContextBreakdown({
  used,
  limit,
  estimated,
  className,
}: ContextBreakdownProps) {
  const percent = usagePercent(used, limit)
  const prefix = estimated ? '约 ' : ''
  const tone = usageTone(percent)
  const remaining = Math.max(0, limit - used)

  return (
    <div data-slot="context-breakdown" className={cn('w-full', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-meta font-medium">上下文用量</h3>
        <span
          data-slot="context-usage-percent"
          className={cn(
            'text-title leading-none font-semibold tracking-[-0.04em] tabular-nums',
            tone === 'critical' && 'text-destructive',
            tone === 'warning' && 'text-amber-700 dark:text-amber-400',
          )}
        >
          {prefix}
          {formatUsagePercent(percent)}
        </span>
      </div>
      <div
        data-slot="context-usage-bar"
        className="bg-muted mt-3 h-1.5 w-full overflow-hidden rounded-full"
      >
        <div
          role="meter"
          aria-label="上下文用量"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${prefix}${formatTokenCount(used)} / ${formatTokenCount(limit)}`}
          className={cn(
            'h-full rounded-full motion-safe:transition-[width] duration-150',
            tone === 'critical' && 'bg-destructive',
            tone === 'warning' && 'bg-amber-500',
            tone === 'normal' && 'bg-primary',
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="text-muted-foreground mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-caption tabular-nums">
        <span>
          已用{' '}
          <span>
            {formatTokenCount(used)} / {formatTokenCount(limit)}
          </span>
        </span>
        {limit > 0 ? <span>剩余 {formatTokenCount(remaining)}</span> : null}
      </div>
    </div>
  )
}
