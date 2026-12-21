import { useAuiState } from '@assistant-ui/react'
import type { PropsWithChildren } from 'react'
import { ChainOfThoughtGroup } from '@/components/assistant-ui/elements/chain-of-thought.aui'
import type { ThreadGroupPart } from '@/components/assistant-ui/elements/thread-components-context'
import { SourceIcons } from '@/components/assistant-ui/elements/web-source.aui'
import {
  formatSummary,
  summarizeProcess,
  type ProcessPart,
} from './chain-of-thought-summary'
import { toolState } from './web-tool'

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
  return (
    <ChainOfThoughtGroup
      group={group}
      requiresAction={items.some(
        item => item.type === 'tool-call' && item.state === 'action',
      )}
      summary={
        <>
          <span className="min-w-0 wrap-anywhere">
            {formatSummary(summary)}
          </span>
          <SourceIcons sources={summary.sources} />
        </>
      }
    >
      {children}
    </ChainOfThoughtGroup>
  )
}
