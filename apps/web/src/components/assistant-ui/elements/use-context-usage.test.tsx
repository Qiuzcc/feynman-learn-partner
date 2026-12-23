import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useContextUsage } from './use-context-usage'

const mocks = vi.hoisted(() => ({
  useAuiState: vi.fn(),
}))

vi.mock('@assistant-ui/react', () => ({
  useAuiState: mocks.useAuiState,
}))

function setMessages(messages: unknown[]) {
  mocks.useAuiState.mockImplementation(
    (selector: (state: { thread: { messages: unknown[] } }) => unknown) =>
      selector({ thread: { messages } }),
  )
}

function pendingEstimate() {
  const pending = Promise.withResolvers<number>()
  const signals: AbortSignal[] = []
  return {
    resolve: pending.resolve,
    load: (signal: AbortSignal) => {
      signals.push(signal)
      return pending.promise
    },
    active: () => signals.filter(signal => !signal.aborted),
  }
}

beforeEach(() => {
  mocks.useAuiState.mockReset()
})

describe('useContextUsage', () => {
  it('reads the latest step from the newest assistant message', () => {
    setMessages([
      {
        id: 'assistant-1',
        role: 'assistant',
        metadata: {
          steps: [{ usage: { inputTokens: 999, outputTokens: 999 } }],
        },
      },
      {
        id: 'user-1',
        role: 'user',
        metadata: {
          steps: [{ usage: { inputTokens: 500, outputTokens: 500 } }],
        },
      },
      {
        id: 'assistant-2',
        role: 'assistant',
        metadata: {
          steps: [
            { usage: { inputTokens: 100, outputTokens: 100 } },
            { usage: { inputTokens: 80, outputTokens: 30 } },
          ],
        },
      },
    ])

    const { result } = renderHook(() => useContextUsage())

    expect(result.current).toEqual({ used: 110, messageId: 'assistant-2' })
  })

  it('retains the last reading while a new turn streams and prefers the fresh step on completion', () => {
    const previous = {
      id: 'a',
      role: 'assistant',
      metadata: { steps: [{ usage: { inputTokens: 30, outputTokens: 10 } }] },
    }
    const user = { id: 'u', role: 'user' }
    const reply = { id: 'b', role: 'assistant' }
    const load = vi.fn()
    setMessages([previous, user, reply])
    const { result, rerender } = renderHook(
      running => useContextUsage(running, load),
      { initialProps: true },
    )
    expect(result.current).toMatchObject({ used: 40, messageId: 'a' })
    setMessages([
      previous,
      user,
      {
        ...reply,
        metadata: { steps: [{ usage: { inputTokens: 75, outputTokens: 5 } }] },
      },
    ])
    rerender(false)
    expect(result.current).toMatchObject({ used: 80, messageId: 'b' })
    expect(load).not.toHaveBeenCalled()
  })

  it('uses the updated estimate in a compacted stream instead of stale steps', () => {
    setMessages([
      {
        id: 'a',
        role: 'assistant',
        metadata: {
          steps: [{ usage: { inputTokens: 75, outputTokens: 5 } }],
          custom: { contextEstimate: 25 },
        },
      },
    ])
    const load = vi.fn()
    const { result } = renderHook(() => useContextUsage(false, load))
    expect(result.current).toMatchObject({ used: 25, estimated: true })
    expect(load).not.toHaveBeenCalled()
  })

  it('cancels stale work when another thread uses the same message id', async () => {
    setMessages([{ id: 'shared-id', role: 'assistant' }])
    const first = vi.fn((_signal: AbortSignal) => new Promise<number>(() => {}))
    const second = vi.fn().mockResolvedValue(33)
    const { result, rerender } = renderHook(
      load => useContextUsage(false, load),
      { initialProps: first },
    )
    rerender(second)
    expect(first.mock.calls[0]![0].aborted).toBe(true)
    await waitFor(() => expect(result.current.used).toBe(33))
  })

  it('keeps only the current estimate while pending', async () => {
    setMessages([{ id: 'shared-id', role: 'assistant' }])
    const a = pendingEstimate(),
      b = pendingEstimate(),
      c = pendingEstimate()
    const { result, rerender, unmount } = renderHook(
      load => useContextUsage(false, load),
      { initialProps: a.load },
    )
    expect(a.active()).toHaveLength(1)
    rerender(b.load)
    expect(a.active()).toHaveLength(0)
    expect(b.active()).toHaveLength(1)
    await act(async () => b.resolve(33))
    expect(result.current.used).toBe(33)
    await act(async () => a.resolve(500))
    expect(result.current.used).toBe(33)
    rerender(c.load)
    expect(c.active()).toHaveLength(1)
    unmount()
    expect(c.active()).toHaveLength(0)
  })

  it('does not request an estimate for a draft', () => {
    setMessages([])
    const load = vi.fn()
    const { result } = renderHook(() => useContextUsage(false, load))
    expect(result.current.used).toBe(0)
    expect(load).not.toHaveBeenCalled()
  })

  it('ignores a late estimate after a newer reply arrives', async () => {
    const pending = pendingEstimate()
    const { load } = pending
    setMessages([{ id: 'a', role: 'assistant' }])
    const { result, rerender } = renderHook(() => useContextUsage(false, load))
    expect(pending.active()).toHaveLength(1)
    setMessages([
      {
        id: 'b',
        role: 'assistant',
        metadata: { steps: [{ usage: { inputTokens: 75, outputTokens: 5 } }] },
      },
    ])
    rerender()
    expect(pending.active()).toHaveLength(0)
    await act(async () => pending.resolve(500))
    expect(result.current).toMatchObject({ used: 80, messageId: 'b' })
  })

  it('never converts a failed lookup into a measured zero', async () => {
    setMessages([{ id: 'a', role: 'assistant' }])
    const load = vi.fn().mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useContextUsage(false, load))
    await waitFor(() =>
      expect(result.current).toMatchObject({ used: null, loading: false }),
    )
  })

  it.each([
    ['missing metadata', { id: 'assistant-1', role: 'assistant' }],
    ['missing steps', { id: 'assistant-1', role: 'assistant', metadata: {} }],
    [
      'invalid usage',
      {
        id: 'assistant-1',
        role: 'assistant',
        metadata: {
          steps: [{ usage: { inputTokens: 'bad', outputTokens: 1 } }],
        },
      },
    ],
    [
      'negative usage',
      {
        id: 'assistant-1',
        role: 'assistant',
        metadata: { steps: [{ usage: { inputTokens: -1, outputTokens: 1 } }] },
      },
    ],
    [
      'custom context usage',
      {
        id: 'assistant-1',
        role: 'assistant',
        metadata: {
          custom: {
            contextUsage: {
              messageTokens: 500,
              messageThreshold: 1000,
            },
          },
        },
      },
    ],
  ])('estimates usage for %s', async (_label, message) => {
    setMessages([message])

    const pending = pendingEstimate()
    const { result } = renderHook(() => useContextUsage(false, pending.load))
    expect(pending.active()).toHaveLength(1)
    await act(async () => pending.resolve(500))
    await waitFor(() =>
      expect(result.current).toMatchObject({
        used: 500,
        messageId: 'assistant-1',
        estimated: true,
      }),
    )
    expect(pending.active()).toHaveLength(0)
  })
})
