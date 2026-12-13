import { renderHook } from '@testing-library/react'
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
  ])('returns zero for %s', (_label, message) => {
    setMessages([message])

    const { result } = renderHook(() => useContextUsage())

    expect(result.current).toEqual({ used: 0, messageId: '' })
  })
})
