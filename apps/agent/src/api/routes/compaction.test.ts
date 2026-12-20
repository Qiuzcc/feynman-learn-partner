import type { UIMessageChunk } from 'ai'
import { describe, expect, it, vi } from 'vitest'

import { withAwaitedProactiveCompaction } from './chat'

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

describe('withAwaitedProactiveCompaction', () => {
  it('reports the new estimate after compaction without losing the model steps', async () => {
    const finish = finishChunk()
    const chunks = await collect(
      withAwaitedProactiveCompaction(streamOf([finish]), {
        threshold: 100,
        shouldCompact: async () => true,
        compact: async () => ({
          observed: true,
          reflected: false,
          usage: { messageTokens: 5, observationTokens: 20 },
        }),
      }),
    )
    expect(chunks).toMatchObject([
      {
        type: 'finish',
        messageMetadata: {
          contextEstimate: 25,
          steps: [
            { usage: { inputTokens: 60 } },
            { usage: { inputTokens: 80 } },
          ],
        },
      },
    ])
  })

  it('compacts once when the latest step exceeds the threshold', async () => {
    const compact = vi.fn(async () => undefined)
    const shouldCompact = vi.fn(async () => true)
    const finish = finishChunk()

    const chunks = await collect(
      withAwaitedProactiveCompaction(streamOf([finish]), {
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
        withAwaitedProactiveCompaction(streamOf([finishChunk()]), {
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
      withAwaitedProactiveCompaction(streamOf([finish]), {
        threshold: 1,
        shouldCompact,
        compact,
      }),
    )

    expect(shouldCompact).not.toHaveBeenCalled()
    expect(compact).not.toHaveBeenCalled()
    expect(chunks).toEqual([finish])
  })

  it('waits for compaction before closing the stream', async () => {
    let resolveCompact: (() => void) | undefined
    const compact = vi.fn(
      () =>
        new Promise<void>(resolve => {
          resolveCompact = resolve
        }),
    )
    const collected = collect(
      withAwaitedProactiveCompaction(streamOf([finishChunk()]), {
        threshold: 100,
        shouldCompact: async () => true,
        compact,
      }),
    )

    let closed = false
    const done = collected.then(() => {
      closed = true
    })
    await vi.waitFor(() => expect(compact).toHaveBeenCalledOnce())
    expect(closed).toBe(false)
    resolveCompact?.()
    await done
    expect(closed).toBe(true)
  })

  it('keeps the stream successful when compaction fails', async () => {
    const compact = vi.fn(async () => {
      throw new Error('compaction failed')
    })
    const finish = finishChunk()

    const chunks = await collect(
      withAwaitedProactiveCompaction(streamOf([finish]), {
        threshold: 100,
        shouldCompact: async () => true,
        compact,
      }),
    )

    await vi.waitFor(() => expect(compact).toHaveBeenCalledTimes(1))
    expect(chunks).toEqual([finish])
  })
})
