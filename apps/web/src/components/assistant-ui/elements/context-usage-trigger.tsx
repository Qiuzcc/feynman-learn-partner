import { formatUsagePercent } from './context-breakdown.aui'
import { CircleGauge } from 'lucide-react'
import type { ComponentProps } from 'react'

const RING_RADIUS = 11
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

type Tone = 'normal' | 'warning' | 'critical'
const toneClass = (tone: Tone): string => {
  if (tone === 'critical') return 'text-destructive'
  if (tone === 'warning') return 'text-amber-500 dark:text-amber-400'
  return 'text-muted-foreground'
}

const usageTone = (percent: number): Tone => {
  if (percent >= 100) return 'critical'
  if (percent >= 80) return 'warning'
  return 'normal'
}

export function ContextUsageTrigger({
  percent,
  estimated,
  loading,
  ...props
}: ComponentProps<'button'> & {
  percent: number | null
  estimated?: boolean
  loading?: boolean
}) {
  const tone = usageTone(percent ?? 0)
  const value =
    percent === null
      ? loading
        ? '估算中'
        : '暂不可用'
      : (estimated ? '约 ' : '') + formatUsagePercent(percent)
  const label = `上下文用量：${value}`
  return (
    <button
      type="button"
      data-slot="context-usage-trigger"
      data-tone={tone}
      aria-label={label}
      title={props.disabled ? undefined : label}
      {...props}
      className={`relative inline-flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 focus-visible:ring-3 outline-none transition-colors disabled:pointer-events-none disabled:opacity-50 ${toneClass(tone)}`}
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
          strokeDasharray={`${((percent ?? 0) / 100) * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
          className="stroke-current"
        />
      </svg>
      <CircleGauge className="relative size-3.5" aria-hidden />
    </button>
  )
}
