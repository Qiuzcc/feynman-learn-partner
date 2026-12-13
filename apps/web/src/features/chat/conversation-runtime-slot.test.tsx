import { act, render, screen, within } from '@testing-library/react'
import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ConversationsContext,
  type ConversationsContextValue,
} from './conversations-provider'
import { ConversationRuntimeSlot } from './conversation-runtime-slot'

const mocks = vi.hoisted(() => ({
  useChatRuntime: vi.fn(),
  createChatTransport: vi.fn(),
  assistant: vi.fn(),
}))

vi.mock('@assistant-ui/ai-sdk', () => ({
  useChatRuntime: mocks.useChatRuntime,
}))

vi.mock('./chat-transport', () => ({
  createChatTransport: mocks.createChatTransport,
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

vi.mock('./assistant', () => ({
  Assistant: (props: { contextUsageLimit?: number }) => {
    mocks.assistant(props)
    return <div data-testid="assistant-view" />
  },
}))

type RuntimeOptions = {
  onFinish: (options: { messages: UIMessage[] }) => void
  onError: () => void
}

type TransportOptions = {
  beforeSend?: () => Promise<string>
}

let state = { isRunning: false, messages: [] as UIMessage[] }
let listeners: Set<() => void>
let runtime: AssistantRuntime
let unsubscribe: ReturnType<typeof vi.fn>

function contextValue(
  overrides: Partial<ConversationsContextValue> = {},
): ConversationsContextValue {
  return {
    resourceId: 'resource-a',
    conversations: [],
    loadedThreadId: 'new',
    page: { messages: [], hasMore: false, nextCursor: null },
    loading: false,
    pending: false,
    error: null,
    create: vi.fn(),
    ensureDraftThread: vi.fn(async () => 'thread-a'),
    select: vi.fn(),
    rename: vi.fn(async () => true),
    remove: vi.fn(),
    markThreadDirty: vi.fn(),
    records: [],
    activeRuntimeKey: 'draft:1',
    runningRuntimeKeys: [],
    runningThreadIds: [],
    runningCount: 0,
    canStartRun: true,
    getRuntimeForThread: vi.fn(() => null),
    isRuntimeActive: vi.fn(() => false),
    activateRuntime: vi.fn(),
    setActiveRuntimeKey: vi.fn(),
    attachRuntime: vi.fn(),
    updateRuntimeRunning: vi.fn(),
    updateRuntimeThread: vi.fn(),
    detachRuntime: vi.fn(),
    detachAll: vi.fn(),
    tryReserveRun: vi.fn(() => true),
    releaseRun: vi.fn(),
    autoTitle: vi.fn(async () => {}),
    ...overrides,
  }
}

function renderSlot(value = contextValue()) {
  return render(
    <ConversationsContext.Provider value={value}>
      <ConversationRuntimeSlot
        runtimeKey="draft:1"
        threadId="new"
        initialMessages={[]}
        initialPage={{ hasMore: false, nextCursor: null }}
      />
    </ConversationsContext.Provider>,
  )
}

beforeEach(() => {
  state = { isRunning: false, messages: [] }
  listeners = new Set()
  unsubscribe = vi.fn(() => listeners.clear())
  runtime = {
    thread: {
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return unsubscribe
      },
    },
  } as unknown as AssistantRuntime
  mocks.useChatRuntime.mockReset().mockReturnValue(runtime)
  mocks.createChatTransport.mockReset().mockReturnValue({})
  mocks.assistant.mockReset()
})

describe('ConversationRuntimeSlot', () => {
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

  it('passes no context limit for an unresolved draft', async () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    renderSlot()

    expect(
      await within(target).findByTestId('assistant-view'),
    ).toBeInTheDocument()
    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({ contextUsageLimit: undefined }),
    )
    target.remove()
  })

  it('passes the resolved conversation context limit to the assistant', async () => {
    const target = document.createElement('div')
    target.id = 'chat-runtime-view'
    document.body.append(target)
    const value = contextValue({
      conversations: [
        {
          id: 'thread-a',
          resourceId: 'resource-a',
          title: 'Conversation A',
          contextUsageLimit: 200_000,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })
    renderSlot(value)
    const transport = mocks.createChatTransport.mock
      .calls[0]?.[0] as TransportOptions

    await act(async () => {
      await transport.beforeSend?.()
    })

    expect(mocks.assistant).toHaveBeenLastCalledWith(
      expect.objectContaining({ contextUsageLimit: 200_000 }),
    )
    target.remove()
  })

  it('attaches its runtime on mount', () => {
    const value = contextValue()
    renderSlot(value)

    expect(value.attachRuntime).toHaveBeenCalledWith('draft:1', runtime)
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
    const value = contextValue()
    const view = renderSlot(value)
    view.unmount()

    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(value.detachRuntime).toHaveBeenCalledWith('draft:1')
  })

  it('auto-titles the resolved thread after a draft finishes', async () => {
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

    expect(value.ensureDraftThread).toHaveBeenCalledTimes(1)
    expect(value.autoTitle).toHaveBeenCalledWith('thread-a', [])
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
