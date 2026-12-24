import { WorkspaceMask } from '@/components/workspace/workspace-mask'
import type { ThreadProps } from '@/components/assistant-ui/elements/thread.aui'
import { testScope } from '@/test/scope'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Assistant } from './assistant'

const mocks = vi.hoisted(() => ({
  knowledgeDoc: vi.fn(),
  useAuiState: vi.fn(),
  useChatRuntime: vi.fn(),
  thread: vi.fn(),
  history: vi.fn(),
}))

vi.mock('@assistant-ui/ai-sdk', () => ({
  useChatRuntime: mocks.useChatRuntime,
}))

vi.mock('@assistant-ui/react', () => ({
  useAuiState: mocks.useAuiState,
}))

vi.mock('@/features/knowledge-doc/knowledge-doc-context', () => ({
  useOptionalKnowledgeDocContext: mocks.knowledgeDoc,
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
  mocks.knowledgeDoc.mockReset().mockReturnValue(null)
  mocks.useAuiState.mockReset()
  mocks.useChatRuntime.mockReset()
  mocks.thread.mockReset()
  mocks.history.mockReset().mockReturnValue({ hasEarlier: true })
})

describe('Assistant', () => {
  it('keeps the workflow block scoped to its thread and restores independent restrictions', () => {
    const startOrOpen = vi.fn()
    const workflow = { threadId: 'thread-a', blocksSend: true, startOrOpen }
    mocks.knowledgeDoc.mockReturnValue(workflow)
    mocks.useAuiState.mockReturnValue('message-id')
    const view = (threadId: string, sendDisabledReason?: string) => (
      <Assistant
        scope={testScope}
        threadId={threadId}
        contextUsageLimit={128_000}
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        sendDisabledReason={sendDisabledReason}
        modelOptions={{ models: [], status: 'ready' }}
        initialPage={{ hasMore: false, nextCursor: null }}
      />
    )
    const props = () => mocks.thread.mock.calls.at(-1)?.[0] as ThreadProps
    const { rerender } = render(view('thread-a'))
    expect(props()).toMatchObject({ canSend: false, canEditInput: true })
    expect(props().actions?.slashCommand?.disabled).toBe(true)
    props().actions?.slashCommand?.onExecute()
    expect(startOrOpen).not.toHaveBeenCalled()

    rerender(view('thread-b'))
    expect(props().canSend).toBe(true)
    expect(props().actions?.slashCommand?.disabled).toBe(false)

    mocks.knowledgeDoc.mockReturnValue({ ...workflow, blocksSend: false })
    rerender(view('thread-a', '请先选择模型'))
    expect(props()).toMatchObject({
      canSend: false,
      canEditInput: false,
      sendDisabledReason: '请先选择模型',
    })
    mocks.useAuiState.mockReturnValue(null)
    rerender(view('thread-a'))
    expect(props().actions?.slashCommand?.disabled).toBe(true)
  })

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
    const props = mocks.thread.mock.calls.at(-1)?.[0] as ThreadProps
    expect(props.components?.Welcome).toBeTypeOf('function')
    expect(props.components?.composerExtra).toBeDefined()
  })
})
it('copies only the diagnostic summary on an explicit click', async () => {
  const id = '2c37c25c-4909-4f76-b19b-410e1f814ddb'
  const writeText = vi.fn().mockResolvedValue(undefined)
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
  try {
    render(
      <Assistant
        scope={testScope}
        threadId="PRIVATE_TEST_SENTINEL"
        contextUsageLimit={1000}
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        modelOptions={{ models: [], status: 'ready' }}
        initialPage={{ hasMore: false, nextCursor: null }}
        diagnostic={{ time: 0, requestId: id }}
      />,
    )
    const Notice = mocks.thread.mock.calls.at(-1)?.[0].components.ComposerNotice
    render(<Notice focusInput={vi.fn()} />)
    expect(writeText).not.toHaveBeenCalled()
    screen.getByRole('button', { name: '复制排障信息' }).click()
    await screen.findByText('已复制')
    expect(writeText).toHaveBeenCalledWith(
      '1970-01-01T00:00:00.000Z unknown ' + id,
    )
  } finally {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})
