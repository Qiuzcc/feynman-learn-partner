import { Popover } from '@base-ui/react/popover'
import { CircleGauge } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import type { ContextUsage } from '@mastra-demo/contracts'
import { compactContext, getContextUsage } from '@/features/chat/api'
import { cn } from '@/lib/utils'

const RING_RADIUS = 11
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

type Tone = 'normal' | 'warning' | 'critical'
type CompactStatus = 'idle' | 'compacting' | 'done' | 'empty'

const toneClass = (tone: Tone): string => {
  if (tone === 'critical') return 'text-destructive'
  if (tone === 'warning') return 'text-amber-500 dark:text-amber-400'
  return 'text-muted-foreground'
}

const usagePercent = (usage: ContextUsage): number => {
  if (usage.messageThreshold <= 0) return 0
  return Math.min(
    100,
    Math.round((usage.messageTokens / usage.messageThreshold) * 100),
  )
}

const usageTone = (percent: number): Tone => {
  if (percent >= 100) return 'critical'
  if (percent >= 80) return 'warning'
  return 'normal'
}

const formatTokens = (tokens: number): string => tokens.toLocaleString('en-US')

const formatRelativeTime = (iso: string, now: number): string => {
  const minutes = Math.max(
    0,
    Math.round((now - new Date(iso).getTime()) / 60_000),
  )
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.round(hours / 24)} 天前`
}

export type ContextUsageIndicatorProps = {
  resourceId: string
  threadId: string
  contextUsageLimit?: number
  isRunning?: boolean
}

/**
 * Composer-side gauge for the conversation's context budget: how much of the
 * observational-memory threshold the pending messages occupy, plus a manual
 * compaction trigger. Renders nothing until a usable snapshot arrives.
 */
export function ContextUsageIndicator({
  resourceId,
  threadId,
  isRunning = false,
}: ContextUsageIndicatorProps) {
  const [usage, setUsage] = useState<ContextUsage | null>(null)
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<CompactStatus>('idle')
  const [readError, setReadError] = useState<string | null>(null)
  const [compactError, setCompactError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [openedAt, setOpenedAt] = useState(0)
  const latestRequest = useRef(0)

  useEffect(() => {
    const request = latestRequest.current + 1
    latestRequest.current = request

    void getContextUsage(resourceId, threadId)
      .then(next => {
        if (latestRequest.current !== request) return
        setUsage(next)
        setReadError(null)
        setStatus(current => (current === 'compacting' ? current : 'idle'))
      })
      .catch(cause => {
        if (latestRequest.current !== request) return
        setReadError(cause instanceof Error ? cause.message : String(cause))
      })
  }, [resourceId, threadId, isRunning, refreshKey])

  const handleOpenChange = useCallback((next: boolean) => {
    setOpen(next)
    if (!next) return
    setOpenedAt(Date.now())
    setRefreshKey(current => current + 1)
  }, [])

  const compact = useCallback(async () => {
    if (!usage || status === 'compacting') return
    // Invalidate any usage read still in flight so its result cannot overwrite
    // or explain away what this compaction is about to report.
    latestRequest.current += 1
    setStatus('compacting')
    setReadError(null)
    setCompactError(null)

    try {
      const result = await compactContext(resourceId, threadId)
      setUsage(result.usage)
      setStatus(result.observed || result.reflected ? 'done' : 'empty')
    } catch (cause) {
      setStatus('idle')
      setCompactError(
        (cause instanceof Error ? cause.message : String(cause)).slice(0, 200),
      )
    }
  }, [resourceId, threadId, status, usage])

  if (!usage || !usage.enabled) return null

  const percent = usagePercent(usage)
  const tone = usageTone(percent)
  const remaining = Math.max(0, usage.messageThreshold - usage.messageTokens)
  const lastCompaction =
    usage.lastObservedAt === null
      ? '尚未压缩'
      : `上次压缩 ${formatRelativeTime(usage.lastObservedAt, openedAt)} · 第 ${usage.generationCount} 代`
  const disabled =
    usage.messageTokens === 0 ||
    usage.isCompacting ||
    status === 'compacting' ||
    status === 'empty'

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger
        data-slot="context-usage-trigger"
        data-tone={tone}
        aria-label={`Context usage: ${percent}%`}
        title={`Context usage: ${percent}%`}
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
            className="bg-popover text-popover-foreground z-50 w-72 rounded-xl p-3 text-xs shadow-md ring-1 ring-foreground/10 outline-none"
          >
            <div className="flex items-center justify-between">
              <span className="font-medium">上下文用量</span>
              <span className="text-muted-foreground tabular-nums">
                {percent}%
              </span>
            </div>
            <div className="bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full">
              <div
                data-slot="context-usage-bar"
                className="bg-foreground/70 h-full rounded-full"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p data-slot="context-usage-active" className="mt-1.5 tabular-nums">
              {formatTokens(usage.messageTokens)} /{' '}
              {formatTokens(usage.messageThreshold)} token
            </p>
            <p className="text-muted-foreground">
              还能再放约 {formatTokens(remaining)} token
            </p>
            <p className="text-muted-foreground border-border/60 mt-2 border-t pt-2">
              观察笔记 {formatTokens(usage.observationTokens)} /{' '}
              {formatTokens(usage.observationThreshold)}
            </p>
            <p className="text-muted-foreground mt-1">{lastCompaction}</p>
            {readError === null && compactError === null ? null : (
              <p role="alert" className="text-destructive mt-2">
                {compactError ?? readError}
              </p>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-2 w-full"
              disabled={disabled}
              onClick={() => void compact()}
            >
              {status === 'compacting' ? '压缩中…' : '立即压缩上下文'}
            </Button>
            {status === 'done' ? (
              <p className="text-muted-foreground mt-1.5 text-center">已压缩</p>
            ) : null}
            {status === 'empty' || usage.messageTokens === 0 ? (
              <p
                data-slot="context-usage-hint"
                className="text-muted-foreground mt-1.5 text-center"
              >
                暂无可压缩内容
              </p>
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
