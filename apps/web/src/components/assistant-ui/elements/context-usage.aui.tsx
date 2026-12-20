import { Popover } from '@base-ui/react/popover'
import { ContextUsageTrigger } from './context-usage-trigger'
import { useCallback, useContext, useState } from 'react'

import { Button } from '@/components/ui/button'

import { ContextBreakdown, usagePercent } from './context-breakdown.aui'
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
  const disabled =
    !messageId ||
    !used ||
    status === 'compacting' ||
    status === 'empty' ||
    isRunning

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
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={8}>
          <Popover.Popup
            data-slot="context-usage-panel"
            className="bg-popover text-popover-foreground w-[240px] rounded-2xl p-3 text-xs shadow-md ring-1 ring-foreground/10 outline-none"
          >
            {used === null ? (
              <p role="status">
                {loading ? '正在估算上下文用量…' : '上下文用量暂不可用'}
              </p>
            ) : (
              <ContextBreakdown
                used={used}
                limit={limit}
                estimated={estimated}
              />
            )}
            {compactError === null ? null : (
              <p role="alert" className="text-destructive mt-2">
                {compactError}
              </p>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-3 w-full"
              disabled={disabled}
              onClick={() => void compact()}
            >
              {status === 'compacting' ? '正在整理…' : '整理上下文'}
            </Button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
