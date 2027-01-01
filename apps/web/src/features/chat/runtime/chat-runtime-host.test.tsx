import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { testScope } from '@/test/scope'
import { render, screen } from '@testing-library/react'
import { act, renderHook } from '@testing-library/react'
import type { AssistantRuntime } from '@assistant-ui/react'
import { describe, expect, it, vi } from 'vitest'

import {
  ConversationsContext,
  type ConversationsContextValue,
} from '../conversations/conversations-context'
import {
  useChatRuntimeRegistry,
  type ChatRuntimeRecord,
} from '../conversations/chat-runtime-registry'
import { ChatRuntimeHost } from './chat-runtime-host'

vi.mock('./conversation-runtime-slot', () => ({
  ConversationRuntimeSlot: ({ runtimeKey }: { runtimeKey: string }) => (
    <div data-testid={`slot-${runtimeKey}`} />
  ),
}))

function record(
  runtimeKey: string,
  overrides: Partial<ChatRuntimeRecord> = {},
): ChatRuntimeRecord {
  return {
    runtimeKey,
    threadId: runtimeKey,
    runtime: null,
    isRunning: false,
    initialMessages: [],
    initialPage: { hasMore: false, nextCursor: null },
    ...overrides,
  }
}

function contextValue(
  registry: ReturnType<typeof useChatRuntimeRegistry>,
): ConversationsContextValue {
  return {
    ...registry,
    welcomeSuggestions: [],
    conversations: [],
    draftModelConfig: null,
    setDraftModelConfig: vi.fn(),
    updateModelConfig: vi.fn(async () => ({ ok: true as const })),
    loadedThreadId: null,
    page: { messages: [], hasMore: false, nextCursor: null },
    loading: false,
    selectedThreadId: null,
    navigation: null,
    navigationError: null,
    retryNavigation: vi.fn(),
    dismissNavigationError: vi.fn(),
    writeIssues: [],
    dismissIssue: vi.fn(),
    forkingMessageId: () => null,
    verifyDeletion: vi.fn(),
    isDeleting: () => false,
    isDeleted: () => false,
    error: null,
    create: vi.fn(),
    ensureDraftThread: vi.fn(async () => 'thread-a'),
    fork: vi.fn(async () => false),
    select: vi.fn(),
    rename: vi.fn(async () => true),
    remove: vi.fn(),
    markThreadDirty: vi.fn(),
    previewTitle: vi.fn(),
    applyGeneratedTitle: vi.fn(),
  }
}

function renderHost(value: ConversationsContextValue) {
  return render(
    <WorkspaceScopeProvider scope={testScope}>
      <ConversationsContext.Provider value={value}>
        <ChatRuntimeHost />
      </ConversationsContext.Provider>
    </WorkspaceScopeProvider>,
  )
}

describe('ChatRuntimeHost', () => {
  it('cancels active streams and removes reservations on scope invalidation', () => {
    const controller = new AbortController()
    const cancelRun = vi.fn()
    const { result } = renderHook(() =>
      useChatRuntimeRegistry(controller.signal),
    )
    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.attachRuntime('a', {
        thread: { getState: () => ({ isRunning: true }), cancelRun },
      } as unknown as AssistantRuntime)
      result.current.tryReserveRun('b', 'b')
      controller.abort()
    })
    expect(cancelRun).toHaveBeenCalledOnce()
    expect(result.current.records).toEqual([])
    expect(result.current.runningCount).toBe(0)
  })

  it('renders the active runtime', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    act(() => result.current.activateRuntime(record('a')))

    renderHost(contextValue(result.current))
    expect(screen.getByTestId('slot-a')).toBeInTheDocument()
  })

  it('keeps a background running runtime mounted', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.attachRuntime('a', {
        thread: { getState: () => ({ isRunning: true }), cancelRun: vi.fn() },
      } as unknown as AssistantRuntime)
      result.current.activateRuntime(record('b'))
    })

    renderHost(contextValue(result.current))
    expect(screen.getByTestId('slot-a')).toBeInTheDocument()
    expect(screen.getByTestId('slot-b')).toBeInTheDocument()
  })

  it('does not render an inactive stopped runtime', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    renderHost(
      contextValue({
        ...result.current,
        records: [record('a'), record('b')],
        activeRuntimeKey: 'b',
      }),
    )

    expect(screen.queryByTestId('slot-a')).not.toBeInTheDocument()
    expect(screen.getByTestId('slot-b')).toBeInTheDocument()
  })

  it('keeps a reserved runtime mounted before it starts running', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.tryReserveRun('a', 'a')
      result.current.activateRuntime(record('b'))
    })

    renderHost(contextValue(result.current))
    expect(screen.getByTestId('slot-a')).toBeInTheDocument()
  })
})
