import { testScope } from '@/test/scope'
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
        scope={testScope}
        threadId="thread-a"
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        modelOptions={{ models: [], status: 'ready' }}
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

  it('passes a model-related block reason to the thread', () => {
    render(
      <Assistant
        scope={testScope}
        threadId="thread-a"
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        modelBlockReason="请先选择模型"
        modelOptions={{ models: [], status: 'ready' }}
        initialPage={{ hasMore: false, nextCursor: null }}
        canStartRun
      />,
    )
    expect(mocks.thread).toHaveBeenCalledWith(expect.objectContaining({
      canSend: false,
      sendDisabledReason: '请先选择模型',
    }))
  })

  it('registers the welcome and model selector slots', () => {
    render(
      <Assistant
        scope={testScope}
        threadId="thread-a"
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        modelOptions={{ models: [], status: 'ready' }}
        initialPage={{ hasMore: false, nextCursor: null }}
        canStartRun
      />,
    )
    const props = mocks.thread.mock.calls.at(-1)?.[0] as { components?: { ComposerExtra?: unknown; Welcome?: unknown } }
    expect(props.components?.Welcome).toBeTypeOf('function')
    expect(props.components?.ComposerExtra).toBeTypeOf('function')
  })

  it('passes the send limit state to the thread', () => {
    render(
      <Assistant
        scope={testScope}
        threadId="thread-a"
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        modelOptions={{ models: [], status: 'ready' }}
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
