import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { testScope } from '@/test/scope'
import { DEFAULT_CONTEXT_USAGE_LIMIT } from '@feynman-learn-partner/contracts'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import type { AssistantRuntime, ThreadSuggestion } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ConversationsContext,
  type ConversationsContextValue,
} from '../conversations/conversations-context'
import { RUN_LIMIT_MESSAGE } from '../conversations/chat-runtime-registry'
import { ConversationRuntimeSlot } from './conversation-runtime-slot'

const mocks = vi.hoisted(() => ({
  useChatRuntime: vi.fn(),
  createChatTransport: vi.fn(),
  assistant: vi.fn(),
  useModelOptions: vi.fn(),
  collapseVisibleThreadPath: vi.fn(),
}))

vi.mock('@assistant-ui/ai-sdk', () => ({
  useChatRuntime: mocks.useChatRuntime,
  useAISDKChat: vi.fn(() => undefined),
}))

vi.mock('./chat-transport', () => ({
  createChatTransport: mocks.createChatTransport,
}))

vi.mock('../messages/linear-thread', () => ({
  collapseVisibleThreadPath: mocks.collapseVisibleThreadPath,
}))

vi.mock('@assistant-ui/react', () => ({
  AssistantRuntimeProvider: ({
    children,
    runtime,
  }: {
    children: React.ReactNode
    runtime: AssistantRuntime
  }) => (
    <div data-testid="slot-runtime-provider" data-runtime={runtime}>
      {children}
    </div>
  ),
}))

vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: '/chat/new' }),
}))

vi.mock('./chat-runtime-view-context', () => ({
  useChatRuntimeViewTarget: () => {
    const element = document.getElementById('chat-runtime-view')
    return {
      target: element
        ? { runtimeKey: 'draft:1', element: element as HTMLDivElement }
        : null,
    }
  },
}))

vi.mock('@/features/settings/models/use-model-options', () => ({
  useModelOptions: mocks.useModelOptions,
}))

vi.mock('../components/assistant', () => ({
  Assistant: (props: { contextUsageLimit: number }) => {
    mocks.assistant(props)
    return <div data-testid="assistant-view" />
  },
}))

type RuntimeOptions = {
  suggestions?: readonly ThreadSuggestion[]
  onData: (part: { type: string; data?: unknown }) => void
  onFinish: (options: { messages: UIMessage[] }) => void
  onError: () => void
}

type TransportOptions = {
  beforeSend?: () => Promise<string>
  onUserMessage?: (threadId: string, message: UIMessage) => void
  getReplaceFromMessageId?: () => string | null
  onEditStart?: () => void
}

let state = { isRunning: false, messages: [] as UIMessage[] }
let listeners: Set<() => void>
let runtime: AssistantRuntime

function contextValue(
  overrides: Partial<ConversationsContextValue> = {},
): ConversationsContextValue {
  return {
    welcomeSuggestions: ['Dynamic one', 'Dynamic two'],
    conversations: [],
    draftModelConfig: null,
    setDraftModelConfig: vi.fn(),
    updateModelConfig: vi.fn(async () => ({ ok: true as const })),
    loadedThreadId: 'new',
    page: { messages: [], hasMore: false, nextCursor: null },
    loading: false,
    pending: false,
    error: null,
    create: vi.fn(),
    ensureDraftThread: vi.fn(async () => 'thread-a'),
    fork: vi.fn(async () => false),
    select: vi.fn(),
    rename: vi.fn(async () => true),
    remove: vi.fn(),
    markThreadDirty: vi.fn(),
    records: [],
    activeRuntimeKey: 'draft:1',
    runningRuntimeKeys: [],
    runningThreadIds: [],
    canStartRun: true,
    attachRuntime: vi.fn(() => vi.fn()),
    updateRuntimeRunning: vi.fn(),
    tryReserveRun: vi.fn(() => true),
    releaseRun: vi.fn(),
    previewTitle: vi.fn(),
    applyGeneratedTitle: vi.fn(),
    ...overrides,
  }
}

function renderSlot(
  value = contextValue(),
  initialMessages: UIMessage[] = [],
  threadId = 'new',
  scope = testScope,
) {
  return render(
    <WorkspaceScopeProvider scope={scope}>
      <ConversationsContext.Provider value={value}>
        <ConversationRuntimeSlot
          runtimeKey="draft:1"
          threadId={threadId}
          initialMessages={initialMessages}
          initialPage={{ hasMore: false, nextCursor: null }}
        />
      </ConversationsContext.Provider>
    </WorkspaceScopeProvider>,
  )
}

beforeEach(() => {
  state = { isRunning: false, messages: [] }
  listeners = new Set()
  runtime = {
    thread: {
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
  } as unknown as AssistantRuntime
  mocks.useChatRuntime.mockReset().mockReturnValue(runtime)
  mocks.createChatTransport.mockReset().mockReturnValue({})
  mocks.assistant.mockReset()
  mocks.collapseVisibleThreadPath.mockReset()
  mocks.useModelOptions.mockReset().mockReturnValue({
    models: [],
    defaults: {
      modelEntryId: 'default-model',
      reasoningLevel: 'high',
      contextUsageLimit: 200_000,
    },
    status: 'ready',
  })
})

describe('ConversationRuntimeSlot', () => {
  it('explains the run limit for an existing conversation', () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    try {
      renderSlot(contextValue({ canStartRun: false }), [], 'thread-a')
      expect(mocks.assistant).toHaveBeenCalledWith(
        expect.objectContaining({ sendDisabledReason: RUN_LIMIT_MESSAGE }),
      )
    } finally {
      target.remove()
    }
  })

  it('hosts the runtime inside an assistant provider while hidden', () => {
    renderSlot()
    expect(screen.getByTestId('slot-runtime-provider')).toHaveAttribute(
      'data-runtime',
      '[object Object]',
    )
  })

  it('portals the visible view into the chat runtime target', async () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    renderSlot()

    expect(
      await within(target).findByTestId('assistant-view'),
    ).toBeInTheDocument()
    target.remove()
  })

  it('passes the default threshold for an unresolved draft', async () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    renderSlot()
    expect(
      await within(target).findByTestId('assistant-view'),
    ).toBeInTheDocument()
    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({ contextUsageLimit: 200_000 }),
    )
    target.remove()
  })

  it('prefers the draft selection for the threshold and blocks without a default model', async () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    mocks.useModelOptions.mockReturnValue({
      models: [{ id: 'picked', modelId: 'picked', reasoningLevels: [] }],
      defaults: null,
      status: 'ready',
    })
    renderSlot(
      contextValue({
        draftModelConfig: {
          modelEntryId: 'picked',
          contextUsageLimit: 400_000,
        },
      }),
    )
    expect(
      await within(target).findByTestId('assistant-view'),
    ).toBeInTheDocument()
    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        contextUsageLimit: 400_000,
        sendDisabledReason: undefined,
      }),
    )
    target.remove()
  })

  it('prefers the missing default model reason over the run limit', async () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    mocks.useModelOptions.mockReturnValue({
      models: [{ id: 'picked', modelId: 'picked', reasoningLevels: [] }],
      defaults: null,
      status: 'ready',
    })
    renderSlot(contextValue({ canStartRun: false }))
    expect(
      await within(target).findByTestId('assistant-view'),
    ).toBeInTheDocument()
    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({ sendDisabledReason: '请先选择模型' }),
    )
    target.remove()
  })

  it('blocks a draft without connected models and ignores model state for existing conversations', async () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    renderSlot()
    expect(
      await within(target).findByTestId('assistant-view'),
    ).toBeInTheDocument()
    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sendDisabledReason: {
          placeholder: expect.any(String),
          disableTools: true,
        },
      }),
    )
    mocks.assistant.mockClear()
    mocks.useModelOptions.mockReturnValue({
      models: [],
      defaults: null,
      status: 'loading',
    })
    renderSlot(contextValue({ loadedThreadId: 'thread-a' }), [], 'thread-a')
    await waitFor(() => expect(mocks.assistant).toHaveBeenCalled())
    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({ sendDisabledReason: undefined }),
    )
    target.remove()
  })

  it('uses the contract limit when the existing conversation is unavailable', () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    try {
      renderSlot(contextValue({ loadedThreadId: 'thread-a' }), [], 'thread-a')
      expect(mocks.assistant).toHaveBeenLastCalledWith(
        expect.objectContaining({
          contextUsageLimit: DEFAULT_CONTEXT_USAGE_LIMIT,
        }),
      )
    } finally {
      target.remove()
    }
  })

  it('passes the resolved conversation context limit to the assistant', () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    const value = contextValue({
      conversations: [
        {
          id: 'thread-a',
          resourceId: 'resource-a',
          title: 'Conversation A',
          titleKind: 'generated',
          contextUsageLimit: 96_000,
          modelConfig: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })
    renderSlot(value, [], 'thread-a')
    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({ contextUsageLimit: 96_000 }),
    )
    target.remove()
  })

  it('falls back to global defaults for display on a legacy conversation', async () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    const value = contextValue({
      loadedThreadId: 'thread-a',
      conversations: [
        {
          id: 'thread-a',
          resourceId: 'resource-a',
          title: 'Legacy',
          titleKind: 'generated',
          contextUsageLimit: 128_000,
          modelConfig: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })
    renderSlot(value, [], 'thread-a')
    expect(
      await within(target).findByTestId('assistant-view'),
    ).toBeInTheDocument()
    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        modelConfig: {
          modelEntryId: 'default-model',
          reasoningLevel: 'high',
          contextUsageLimit: 200_000,
        },
      }),
    )
    expect(value.updateModelConfig).not.toHaveBeenCalled()
    target.remove()
  })

  it('discards title and terminal callbacks from a signed-out stream', () => {
    const controller = new AbortController()
    const value = contextValue()
    renderSlot(value, [], 'thread-a', {
      ...testScope,
      signal: controller.signal,
    })
    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions
    controller.abort()
    options.onData({
      type: 'data-thread-title',
      data: { threadId: 'thread-a', title: 'late' },
    })
    options.onFinish({ messages: [] })
    options.onError()
    expect(value.applyGeneratedTitle).not.toHaveBeenCalled()
    expect(value.releaseRun).not.toHaveBeenCalled()
  })

  it('attaches its runtime on mount', () => {
    const value = contextValue()
    renderSlot(value)

    expect(value.attachRuntime).toHaveBeenCalledWith('draft:1', runtime)
  })

  it('collapses the visible path after an edit stream finishes', () => {
    renderSlot()
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions
    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions

    act(() => {
      transport.onEditStart?.()
      options.onFinish({ messages: [] })
    })

    expect(mocks.collapseVisibleThreadPath).toHaveBeenCalledWith(runtime)
  })

  it('collapses the visible path after an edit stream fails', () => {
    renderSlot()
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions
    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions

    act(() => {
      transport.onEditStart?.()
      options.onError()
    })

    expect(mocks.collapseVisibleThreadPath).toHaveBeenCalledWith(runtime)
  })

  it('collapses the visible path when an edit run stops', () => {
    renderSlot()
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions

    act(() => {
      transport.onEditStart?.()
      state = { isRunning: true, messages: [] }
      for (const listener of listeners) listener()
    })
    act(() => {
      state = { isRunning: false, messages: [] }
      for (const listener of listeners) listener()
    })

    expect(mocks.collapseVisibleThreadPath).toHaveBeenCalledWith(runtime)
  })

  it('does not collapse a normal stream', () => {
    renderSlot()
    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions

    act(() => options.onFinish({ messages: [] }))

    expect(mocks.collapseVisibleThreadPath).not.toHaveBeenCalled()
  })

  it('uses shared suggestions for an empty draft', () => {
    renderSlot()

    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions
    expect(options.suggestions).toEqual([
      { prompt: 'Dynamic one' },
      { prompt: 'Dynamic two' },
    ])
  })

  it('hides shared suggestions when the thread already has messages', () => {
    renderSlot(contextValue(), [
      {
        id: 'message-a',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      },
    ])

    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions
    expect(options.suggestions).toEqual([])
  })

  it('clears shared suggestions when a message starts', async () => {
    renderSlot()

    act(() => {
      state = {
        isRunning: true,
        messages: [{ id: 'message-a', role: 'user', parts: [] }],
      }
      for (const listener of listeners) listener()
    })

    await waitFor(() => {
      const options = mocks.useChatRuntime.mock.calls.at(
        -1,
      )?.[0] as RuntimeOptions
      expect(options.suggestions).toEqual([])
    })
  })

  it('syncs running state and marks new message activity dirty', () => {
    const value = contextValue()
    renderSlot(value)

    act(() => {
      state = { isRunning: true, messages: [] }
      for (const listener of listeners) listener()
    })
    expect(value.updateRuntimeRunning).toHaveBeenCalledWith('draft:1', true)

    act(() => {
      state = {
        isRunning: true,
        messages: [{ id: 'm1', role: 'user', parts: [] }],
      }
      for (const listener of listeners) listener()
    })
    expect(value.markThreadDirty).toHaveBeenCalledWith('new')
  })

  it('updates the registry only when running state changes', () => {
    const value = contextValue()
    renderSlot(value)

    act(() => {
      state = { isRunning: true, messages: [] }
      for (const listener of listeners) listener()
    })
    act(() => {
      state = { isRunning: true, messages: [] }
      for (const listener of listeners) listener()
    })

    expect(value.updateRuntimeRunning).toHaveBeenCalledTimes(1)
    expect(value.updateRuntimeRunning).toHaveBeenCalledWith('draft:1', true)
  })

  it('unsubscribes and detaches on unmount', () => {
    const attachRuntime = vi.fn(() => vi.fn())
    const view = renderSlot(contextValue({ attachRuntime }))
    const releases = attachRuntime.mock.results.map(result => result.value)
    expect(listeners.size).toBe(1)
    expect(releases.filter(release => !release.mock.calls.length)).toHaveLength(
      1,
    )
    view.unmount()
    expect(listeners.size).toBe(0)
    for (const release of releases) expect(release).toHaveBeenCalledOnce()
  })

  it('passes user messages to the title preview callback', async () => {
    const value = contextValue()
    renderSlot(value)
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions
    const userMessage: UIMessage = {
      id: 'message-a',
      role: 'user',
      parts: [{ type: 'text', text: 'First question' }],
    }

    await act(async () => {
      await transport.beforeSend?.()
    })
    transport.onUserMessage?.('thread-a', userMessage)

    expect(value.ensureDraftThread).toHaveBeenCalledTimes(1)
    expect(value.previewTitle).toHaveBeenCalledWith('thread-a', userMessage)
  })

  it('applies valid streamed thread titles and ignores invalid data parts', async () => {
    const value = contextValue()
    renderSlot(value)
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions
    await act(async () => {
      await transport.beforeSend?.()
    })
    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions

    act(() => {
      options.onData({
        type: 'data-thread-title',
        data: { threadId: 'thread-a', title: 'Generated title' },
      })
      options.onData({
        type: 'data-thread-title',
        data: { threadId: 'thread-a', title: 42 },
      })
      options.onData({ type: 'data-other', data: { title: 'Ignored' } })
    })

    expect(value.applyGeneratedTitle).toHaveBeenCalledTimes(1)
    expect(value.applyGeneratedTitle).toHaveBeenCalledWith(
      'thread-a',
      'Generated title',
    )
  })

  it('ignores streamed titles for another thread', async () => {
    const value = contextValue()
    renderSlot(value)
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions
    await act(async () => {
      await transport.beforeSend?.()
    })
    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions

    act(() => {
      options.onData({
        type: 'data-thread-title',
        data: { threadId: 'thread-b', title: 'Other title' },
      })
    })

    expect(value.applyGeneratedTitle).not.toHaveBeenCalled()
  })

  it('only releases the run reservation when a draft finishes', async () => {
    const value = contextValue()
    renderSlot(value)
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions

    await act(async () => {
      await transport.beforeSend?.()
    })
    const latestOptions = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions
    latestOptions.onFinish({ messages: [] })

    expect(value.releaseRun).toHaveBeenCalledWith('draft:1')
    expect(value.applyGeneratedTitle).not.toHaveBeenCalled()
    expect(value.previewTitle).not.toHaveBeenCalled()
  })

  it('releases the run reservation on error', () => {
    const value = contextValue()
    renderSlot(value)
    const options = mocks.useChatRuntime.mock.calls[0]?.[0] as RuntimeOptions

    options.onError()
    expect(value.releaseRun).toHaveBeenCalledWith('draft:1')
  })

  it('rejects a send before draft creation when the run limit is full', async () => {
    const value = contextValue({ tryReserveRun: vi.fn(() => false) })
    renderSlot(value)
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions

    await expect(transport.beforeSend?.()).rejects.toThrow('已有 3 个会话')
    expect(value.ensureDraftThread).not.toHaveBeenCalled()
  })
})
it('keeps the retry request id on late callbacks, including failed streams', async () => {
  const target = document.createElement('div')
  target.id = 'chat-runtime-view'
  document.body.append(target)
  try {
    renderSlot()
    const transport = mocks.createChatTransport.mock.calls.at(-1)?.[0]
    const options = mocks.useChatRuntime.mock.calls.at(
      -1,
    )?.[0] as RuntimeOptions
    const id = '2c37c25c-4909-4f76-b19b-410e1f814ddb'
    act(() => {
      const old = transport.beginAttempt()
      const retry = transport.beginAttempt()
      retry(id, 200)
      old('expired', 500)
      options.onError()
    })
    expect(mocks.assistant.mock.calls.at(-1)?.[0].diagnostic.requestId).toBe(id)
  } finally {
    target.remove()
  }
})
