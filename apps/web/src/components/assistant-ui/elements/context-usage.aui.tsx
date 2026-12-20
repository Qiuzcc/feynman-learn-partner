import { Popover } from '@base-ui/react/popover'
import { ChevronRight, Loader2, Sparkles } from 'lucide-react'
import { useCallback, useContext, useState } from 'react'

import { Button } from '@/components/ui/button'

import { ComposerPopover } from './composer-popover'
import { ContextUsageTrigger } from './context-usage-trigger'
import {
  ContextBreakdown,
  usagePercent,
  usageTone,
} from './context-breakdown.aui'
import { ThreadOverlaysDisabledContext } from './thread-overlays-context'
import { useContextUsage } from './use-context-usage'

type CompactStatus = 'idle' | 'compacting' | 'done' | 'empty'

export type ContextUsageIndicatorProps = {
  signal: AbortSignal
  loadEstimate?: (signal: AbortSignal) => Promise<number>
  onCompact: (
    messageId: string,
  ) => Promise<Exclude<CompactStatus, 'compacting'>>
  contextUsageLimit: number
  isRunning?: boolean
  triggerDisabled?: boolean
}

export function ContextUsageIndicator({
  signal,
  onCompact,
  loadEstimate,
  contextUsageLimit: limit,
  isRunning = false,
  triggerDisabled = false,
}: ContextUsageIndicatorProps) {
  const { used, messageId, estimated, loading } = useContextUsage(
    isRunning,
    loadEstimate,
  )
  const overlaysDisabled = useContext(ThreadOverlaysDisabledContext)
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<CompactStatus>('idle')
  const [compactError, setCompactError] = useState<string | null>(null)
  // 新消息到达即重置整理状态：渲染期守卫式调整，避免 effect 内同步 setState 的级联渲染。
  const [prevMessageId, setPrevMessageId] = useState(messageId)
  if (prevMessageId !== messageId) {
    setPrevMessageId(messageId)
    setStatus('idle')
    setCompactError(null)
  }
  const trigger = {
    percent: used === null ? null : usagePercent(used, limit),
    estimated,
    loading,
  }
  const empty = used === 0 || status === 'empty'
  const emphasize = usageTone(trigger.percent ?? 0) !== 'normal'
  const disabled = !messageId || status === 'compacting' || isRunning

  const compact = useCallback(async () => {
    if (!messageId || !used || status === 'compacting' || isRunning) return
    setStatus('compacting')
    setCompactError(null)

    try {
      const next = await onCompact(messageId)
      if (!signal.aborted) setStatus(next)
    } catch (cause) {
      if (signal.aborted) return
      setStatus('idle')
      setCompactError(
        (cause instanceof Error ? cause.message : String(cause)).slice(0, 200),
      )
    }
  }, [isRunning, messageId, onCompact, signal, status, used])

  if (triggerDisabled && open) setOpen(false)
  if (overlaysDisabled) return null
  if (triggerDisabled) return <ContextUsageTrigger {...trigger} disabled />
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<ContextUsageTrigger {...trigger} />} />
      <ComposerPopover
        align="end"
        aria-label="上下文用量"
        data-slot="context-usage-panel"
        className="w-[260px] p-3.5 text-caption"
      >
        {used === null ? (
          <p role="status" className="text-muted-foreground">
            {loading ? '正在估算上下文用量…' : '上下文用量暂不可用'}
          </p>
        ) : (
          <>
            <ContextBreakdown used={used} limit={limit} estimated={estimated} />
            {compactError !== null && (
              <p role="alert" className="mt-2 wrap-anywhere text-destructive">
                {compactError}
              </p>
            )}
            {empty ? (
              <p
                role="status"
                className="mt-3 flex items-center gap-2 border-t border-border/70 pt-3 text-muted-foreground"
              >
                <Sparkles aria-hidden className="size-3.5" />
                暂无需要整理的内容
              </p>
            ) : (
              <div
                className={
                  emphasize
                    ? 'mt-3'
                    : 'mt-3 -mx-1.5 -mb-1.5 border-t border-border/70 pt-1.5'
                }
              >
                <Button
                  type="button"
                  variant={emphasize ? 'default' : 'ghost'}
                  size="sm"
                  className={
                    emphasize
                      ? 'h-8 w-full gap-2'
                      : 'h-8 w-full justify-start gap-2 px-1.5 hover:bg-primary-soft hover:text-primary'
                  }
                  disabled={disabled}
                  onClick={() => void compact()}
                >
                  {status === 'compacting' ? (
                    <Loader2
                      aria-hidden
                      className="size-4 motion-safe:animate-spin"
                    />
                  ) : (
                    <Sparkles aria-hidden className="size-4" />
                  )}
                  {status === 'compacting' ? '正在整理…' : '整理上下文'}
                  {!emphasize && (
                    <ChevronRight
                      aria-hidden
                      className="ml-auto size-4 text-muted-foreground"
                    />
                  )}
                </Button>
              </div>
            )}
          </>
        )}
      </ComposerPopover>
    </Popover.Root>
  )
}
