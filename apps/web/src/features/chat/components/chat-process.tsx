import { useAuiState } from '@assistant-ui/react'
import { useEffect, useState, type PropsWithChildren } from 'react'
import { ChainOfThoughtGroup } from '@/components/assistant-ui/elements/chain-of-thought.aui'
import { ShimmerLabel } from '@/components/assistant-ui/elements/surfaces'
import type { ThreadGroupPart } from '@/components/assistant-ui/elements/thread-components-context'
import { SourceIcons } from '@/components/assistant-ui/elements/web-source.aui'
import {
  formatSummary,
  summarizeProcess,
  type ProcessPart,
} from './chain-of-thought-summary'
import { toolState } from './web-tool'

const shimmerColor = '[--shimmer-color:var(--primary)]'

export function ChatReplyIndicator() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000)
      if (elapsed >= 5) setSeconds(elapsed)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <span
      data-slot="aui_assistant-message-indicator"
      role="status"
      className="inline-flex items-baseline gap-2 text-meta text-muted-foreground"
    >
      <ShimmerLabel className={shimmerColor}>正在准备回复…</ShimmerLabel>
      {seconds > 0 && (
        <span aria-hidden="true" className="text-caption tabular-nums">
          已等待 {seconds} 秒
        </span>
      )}
    </span>
  )
}

export function ChatProcessGroup({
  group,
  children,
}: PropsWithChildren<{ group: ThreadGroupPart }>) {
  const parts = useAuiState(s => s.message.parts)
  const items: ProcessPart[] = []
  for (const index of group.indices) {
    const part = parts[index]
    if (part?.type === 'reasoning') {
      items.push({
        type: 'reasoning',
        text: part.text,
        timing: part.timing,
        running: part.status.type === 'running',
        cancelled:
          part.status.type === 'incomplete' &&
          part.status.reason === 'cancelled',
      })
    } else if (part?.type === 'tool-call') {
      items.push({
        type: 'tool-call',
        toolName: part.toolName,
        toolCallId: part.toolCallId,
        args: part.args,
        result: part.result,
        state: toolState(part),
      })
    }
  }
  const summary = summarizeProcess(items)
  const thinking = items.some(item => item.type === 'reasoning' && item.running)
  return (
    <ChainOfThoughtGroup
      group={group}
      requiresAction={items.some(
        item => item.type === 'tool-call' && item.state === 'action',
      )}
      summary={
        <>
          <ShimmerLabel
            active={thinking}
            className={`min-w-0 wrap-anywhere ${shimmerColor}`}
          >
            {formatSummary(summary)}
          </ShimmerLabel>
          <SourceIcons sources={summary.sources} />
        </>
      }
    >
      {children}
    </ChainOfThoughtGroup>
  )
}
