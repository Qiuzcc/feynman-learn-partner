import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Assistant } from './assistant'

const mocks = vi.hoisted(() => ({
  useChatRuntime: vi.fn(),
  thread: vi.fn(),
  history: vi.fn(),
}))

vi.mock('@assistant-ui/ai-sdk', () => ({
  useChatRuntime: mocks.useChatRuntime,
}))

vi.mock('@assistant-ui/react', () => ({
  useAuiState: vi.fn(),
}))

vi.mock('@/features/chat/assistant-ui/elements/thread.aui', () => ({
  Thread: (props: { canSend?: boolean; sendDisabledReason?: string }) => {
    mocks.thread(props)
    return <div data-testid="thread" />
  },
}))

vi.mock('./history-paging', () => ({
  HistoryPagingProvider: ({
    children,
    initialPage,
  }: {
    children: React.ReactNode
    initialPage: { hasMore: boolean; nextCursor: string | null }
  }) => {
    mocks.history(initialPage)
    return <div>{children}</div>
  },
}))

beforeEach(() => {
  mocks.useChatRuntime.mockReset()
  mocks.thread.mockReset()
  mocks.history.mockReset()
})

describe('Assistant', () => {
  it('renders the thread view without creating a new runtime', () => {
    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialPage={{ hasMore: true, nextCursor: 'cursor-a' }}
        canStartRun
      />,
    )

    expect(screen.getByTestId('thread')).toBeInTheDocument()
    expect(mocks.useChatRuntime).not.toHaveBeenCalled()
    expect(mocks.history).toHaveBeenCalledWith({
      hasMore: true,
      nextCursor: 'cursor-a',
    })
  })

  it('passes the send limit state to the thread', () => {
    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialPage={{ hasMore: false, nextCursor: null }}
        canStartRun={false}
      />,
    )

    expect(mocks.thread).toHaveBeenCalledWith(
      expect.objectContaining({
        canSend: false,
        sendDisabledReason: expect.stringContaining('3 个会话'),
      }),
    )
  })
})
