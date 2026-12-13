import type { UIMessageChunk } from 'ai'
import { describe, expect, it, vi } from 'vitest'

import { withProactiveCompaction } from './context-usage-fallback'

function streamOf(chunks: UIMessageChunk[]): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
}

async function collect(
  stream: ReadableStream<UIMessageChunk>,
): Promise<UIMessageChunk[]> {
  const reader = stream.getReader()
  const chunks: UIMessageChunk[] = []
  while (true) {
    const { done, value } = await reader.read()
    if (done) return chunks
    chunks.push(value)
  }
}

function finishChunk(): UIMessageChunk {
  return {
    type: 'finish',
    messageMetadata: {
      steps: [
        { usage: { inputTokens: 60, outputTokens: 20 } },
        { usage: { inputTokens: 80, outputTokens: 30 } },
      ],
    },
  }
}

describe('withProactiveCompaction', () => {
  it('compacts once when the latest step exceeds the threshold', async () => {
    const compact = vi.fn(async () => undefined)
    const shouldCompact = vi.fn(async () => true)
    const finish = finishChunk()

    const chunks = await collect(
      withProactiveCompaction(streamOf([finish]), {
        threshold: 100,
        shouldCompact,
        compact,
      }),
    )

    await vi.waitFor(() => {
      expect(shouldCompact).toHaveBeenCalledTimes(1)
      expect(compact).toHaveBeenCalledTimes(1)
    })
    expect(chunks).toEqual([finish])
  })

  it.each([
    ['below threshold', 200, true],
    ['zero threshold', 0, true],
    ['already compacting', 100, false],
  ] as const)(
    'skips compaction when %s',
    async (_label, threshold, allowed) => {
      const compact = vi.fn(async () => undefined)
      const shouldCompact = vi.fn(async () => allowed)

      await collect(
        withProactiveCompaction(streamOf([finishChunk()]), {
          threshold,
          shouldCompact,
          compact,
        }),
      )

      expect(compact).not.toHaveBeenCalled()
    },
  )

  it('ignores finish metadata without a valid latest step', async () => {
    const compact = vi.fn(async () => undefined)
    const shouldCompact = vi.fn(async () => true)
    const finish: UIMessageChunk = {
      type: 'finish',
      messageMetadata: { steps: [{ usage: { inputTokens: 'bad' } }] },
    }

    const chunks = await collect(
      withProactiveCompaction(streamOf([finish]), {
        threshold: 1,
        shouldCompact,
        compact,
      }),
    )

    expect(shouldCompact).not.toHaveBeenCalled()
    expect(compact).not.toHaveBeenCalled()
    expect(chunks).toEqual([finish])
  })

  it('closes the stream before compaction finishes', async () => {
    let resolveCompact: (() => void) | undefined
    const compact = vi.fn(
      () =>
        new Promise<void>(resolve => {
          resolveCompact = resolve
        }),
    )
    const collected = collect(
      withProactiveCompaction(streamOf([finishChunk()]), {
        threshold: 100,
        shouldCompact: async () => true,
        compact,
      }),
    )

    const result = await Promise.race([
      collected.then(() => 'closed'),
      new Promise(resolve => setTimeout(() => resolve('blocked'), 50)),
    ])
    resolveCompact?.()

    expect(result).toBe('closed')
  })

  it('keeps the stream successful when compaction fails', async () => {
    const compact = vi.fn(async () => {
      throw new Error('compaction failed')
    })
    const finish = finishChunk()

    const chunks = await collect(
      withProactiveCompaction(streamOf([finish]), {
        threshold: 100,
        shouldCompact: async () => true,
        compact,
      }),
    )

    await vi.waitFor(() => expect(compact).toHaveBeenCalledTimes(1))
    expect(chunks).toEqual([finish])
  })
})
