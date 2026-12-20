import { useEffect, useState } from 'react'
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

type Reading = {
  messageId: string
  used: number | null
  estimated?: boolean
  loading?: boolean
}

function readContextUsage(
  messages: readonly unknown[],
  running: boolean,
): Reading {
  // 生成期间只看本轮用户消息之前的读数，避免读取尚未带 usage 的流式回复。
  const end = running
    ? messages.findLastIndex(message => asRecord(message)?.role === 'user')
    : messages.length
  for (let index = end - 1; index >= 0; index--) {
    const message = asRecord(messages[index])
    if (message?.role !== 'assistant' && message?.role !== 'user') continue
    const messageId = typeof message.id === 'string' ? message.id : ''
    const metadata = asRecord(message.metadata)
    const estimate = tokenCount(asRecord(metadata?.custom)?.contextEstimate)
    if (estimate !== undefined)
      return { used: estimate, messageId, estimated: true }
    const steps = message.role === 'assistant' ? metadata?.steps : undefined
    const usage = asRecord(
      asRecord(Array.isArray(steps) ? steps.at(-1) : undefined)?.usage,
    )
    const input = tokenCount(usage?.inputTokens)
    const output = tokenCount(usage?.outputTokens)
    const used =
      input === undefined || output === undefined ? 0 : input + output
    return { used: used > 0 ? used : null, messageId }
  }
  return { used: 0, messageId: '' }
}

export function useContextUsage(
  running = false,
  loadEstimate?: (signal: AbortSignal) => Promise<number>,
): Reading {
  const messages = useAuiState(state => state.thread.messages)
  const reading = readContextUsage(messages, running)
  const missingId = reading.used === null ? reading.messageId : ''
  const [fallback, setFallback] = useState<{
    id: string
    load: typeof loadEstimate
    used: number | null
  }>()
  const current =
    fallback?.id === missingId && fallback.load === loadEstimate
      ? fallback
      : undefined

  useEffect(() => {
    if (!missingId || running || !loadEstimate || current) return
    const controller = new AbortController()
    const { signal } = controller
    void loadEstimate(signal)
      .catch(() => null)
      .then(value => {
        if (!signal.aborted) {
          setFallback({
            id: missingId,
            load: loadEstimate,
            used: tokenCount(value) ?? null,
          })
        }
      })
    return () => controller.abort()
  }, [missingId, running, loadEstimate, current])

  if (reading.used !== null) return reading
  return {
    messageId: missingId,
    used: current?.used ?? null,
    loading: !!loadEstimate && !current && !running,
    estimated: current?.used != null,
  }
}
