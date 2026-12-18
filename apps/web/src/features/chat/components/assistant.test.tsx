import { WorkspaceMask } from '@/components/workspace/workspace-mask'
import type { ThreadProps } from '@/components/assistant-ui/elements/thread.aui'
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

vi.mock('@/components/assistant-ui/elements/thread.aui', () => ({
  Thread: (props: ThreadProps) => {
    mocks.thread(props)
    return <div data-testid="thread" />
  },
}))

vi.mock('./history-paging', () => ({
  useHistoryPaging: mocks.history,
}))

beforeEach(() => {
  mocks.useChatRuntime.mockReset()
  mocks.thread.mockReset()
  mocks.history.mockReset().mockReturnValue({ hasEarlier: true })
})

describe('Assistant', () => {
  it('renders the thread view without creating a new runtime', () => {
    render(
      <Assistant
        scope={testScope}
        threadId="thread-a"
        contextUsageLimit={128_000}
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        modelOptions={{ models: [], status: 'ready' }}
        initialPage={{ hasMore: true, nextCursor: 'cursor-a' }}
      />,
    )

    expect(screen.getByTestId('thread')).toBeInTheDocument()
    expect(mocks.useChatRuntime).not.toHaveBeenCalled()
    expect(mocks.thread).toHaveBeenCalledWith(
      expect.objectContaining({ paging: { hasEarlier: true }, canSend: true }),
    )
    expect(mocks.history).toHaveBeenCalledWith(testScope, 'thread-a', {
      hasMore: true,
      nextCursor: 'cursor-a',
    })
  })

  it('passes a model-related block reason to the thread', () => {
    render(
      <Assistant
        scope={testScope}
        threadId="thread-a"
        contextUsageLimit={128_000}
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        sendDisabledReason="请先选择模型"
        modelOptions={{ models: [], status: 'ready' }}
        initialPage={{ hasMore: false, nextCursor: null }}
      />,
    )
    expect(mocks.thread).toHaveBeenCalledWith(
      expect.objectContaining({
        canSend: false,
        sendDisabledReason: '请先选择模型',
      }),
    )
  })

  it('disables thread overlays when the workspace is masked', () => {
    render(
      <WorkspaceMask.Provider value={true}>
        <Assistant
          scope={testScope}
          threadId="thread-a"
          contextUsageLimit={128_000}
          modelConfig={null}
          onModelConfigChange={vi.fn()}
          modelOptions={{ models: [], status: 'ready' }}
          initialPage={{ hasMore: false, nextCursor: null }}
        />
      </WorkspaceMask.Provider>,
    )
    expect(mocks.thread).toHaveBeenCalledWith(
      expect.objectContaining({ overlaysDisabled: true }),
    )
  })

  it('registers the welcome and model selector slots', () => {
    render(
      <Assistant
        scope={testScope}
        threadId="thread-a"
        contextUsageLimit={128_000}
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        modelOptions={{ models: [], status: 'ready' }}
        initialPage={{ hasMore: false, nextCursor: null }}
      />,
    )
    const props = mocks.thread.mock.calls.at(-1)?.[0] as {
      components?: { ComposerExtra?: unknown; Welcome?: unknown }
    }
    expect(props.components?.Welcome).toBeTypeOf('function')
    expect(props.components?.ComposerExtra).toBeTypeOf('function')
  })
})
