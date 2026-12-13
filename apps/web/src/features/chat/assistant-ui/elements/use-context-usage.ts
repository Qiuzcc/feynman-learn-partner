import { useAuiState } from '@assistant-ui/react'

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  return value as Record<string, unknown>
}

function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined
}

function readContextUsage(messages: readonly unknown[]): {
  used: number
  messageId: string
} {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = asRecord(messages[index])
    if (message?.role !== 'assistant') continue

    const steps = asRecord(message.metadata)?.steps
    const usage = asRecord(
      asRecord(Array.isArray(steps) ? steps.at(-1) : undefined)?.usage,
    )
    const input = tokenCount(usage?.inputTokens)
    const output = tokenCount(usage?.outputTokens)
    if (input === undefined || output === undefined) {
      return { used: 0, messageId: '' }
    }

    return {
      used: input + output,
      messageId: typeof message.id === 'string' ? message.id : '',
    }
  }

  return { used: 0, messageId: '' }
}

export function useContextUsage(): { used: number; messageId: string } {
  const messages = useAuiState(state => state.thread.messages)
  return readContextUsage(messages)
}
