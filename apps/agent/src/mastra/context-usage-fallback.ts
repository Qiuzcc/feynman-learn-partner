import type { UIMessageChunk } from 'ai'

type ProactiveCompactionOptions = {
  threshold: number
  shouldCompact: () => Promise<boolean>
  compact: () => Promise<unknown>
}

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

function latestStepTokens(metadata: unknown): number | undefined {
  const steps = asRecord(metadata)?.steps
  if (!Array.isArray(steps)) return undefined
  const usage = asRecord(asRecord(steps.at(-1))?.usage)
  const input = tokenCount(usage?.inputTokens)
  const output = tokenCount(usage?.outputTokens)
  if (input === undefined || output === undefined) return undefined
  return input + output
}

export function withProactiveCompaction(
  stream: ReadableStream<UIMessageChunk>,
  { threshold, shouldCompact, compact }: ProactiveCompactionOptions,
): ReadableStream<UIMessageChunk> {
  let checked = false
  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        controller.enqueue(chunk)
        if (checked || chunk.type !== 'finish') return
        checked = true

        const used = latestStepTokens(chunk.messageMetadata)
        if (used === undefined || threshold <= 0 || used < threshold) return

        void (async () => {
          try {
            if (await shouldCompact()) await compact()
          } catch {
            return
          }
        })()
      },
    }),
  )
}
