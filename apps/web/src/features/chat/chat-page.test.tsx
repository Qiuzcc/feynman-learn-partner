import type { AssistantRuntime } from '@assistant-ui/react'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import type { AssistantProps } from '@/features/chat/assistant'
import { useKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'
import type { ConversationDTO } from '@mastra-demo/contracts'
import { ChatPage } from './chat-page'
import { ChatRuntimeHost } from './chat-runtime-host'
import { ChatRuntimeViewProvider } from './chat-runtime-view-context'
import { KnowledgeDocBridge } from './knowledge-doc-bridge'
import {
  ConversationsContext,
  type ConversationsContextValue,
} from './conversations-provider'

vi.mock('./chat-runtime-host', async () => {
  const { createPortal } = await import('react-dom')
  const { useChatRuntimeViewTarget } = await import(
    './chat-runtime-view-context'
  )
  const { useConversations: useConversationsContext } = await import(
    './conversations-provider'
  )
  return {
    ChatRuntimeHost: () => {
      const { records, activeRuntimeKey, canStartRun } =
        useConversationsContext()
      const { target } = useChatRuntimeViewTarget()
      const active = records.find(
        record => record.runtimeKey === activeRuntimeKey,
      )
      return target && active?.runtime ? (
        createPortal(
          <FakeAssistant
            resourceId="resource-a"
            threadId={active.threadId}
            initialPage={active.initialPage}
            canStartRun={canStartRun}
          />,
          target.element,
        )
      ) : null
    },
  }
})

vi.mock('@/features/knowledge-doc/knowledge-doc-panel', async () => {
  const { useKnowledgeDocContext: useContext } =
    await import('@/features/knowledge-doc/knowledge-doc-context')
  return {
    KnowledgeDocPanel: () => {
      const { threadId } = useContext()
      return <div data-testid="knowledge-doc-panel" data-thread={threadId} />
    },
  }
})

const conversationA: ConversationDTO = {
  id: 'thread-a',
  resourceId: 'resource-a',
  title: 'Conversation A',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const conversationB: ConversationDTO = {
  ...conversationA,
  id: 'thread-b',
  title: 'Conversation B',
}

const activeRuntime = { thread: {} } as unknown as AssistantRuntime

function FakeAssistant(props: AssistantProps) {
  const { openPanel } = useKnowledgeDocContext()

  return (
    <section data-testid="assistant" data-thread-id={props.threadId}>
      <button type="button" onClick={openPanel}>
        Open knowledge doc
      </button>
    </section>
  )
}

function createValue(
  overrides: Partial<ConversationsContextValue> = {},
): ConversationsContextValue {
  return {
    resourceId: 'resource-a',
    conversations: [conversationA, conversationB],
    loadedThreadId: 'thread-a',
    page: { messages: [], hasMore: false, nextCursor: null },
    loading: false,
    pending: false,
    error: null,
    create: vi.fn(),
    ensureDraftThread: vi.fn(async () => 'thread-b'),
    select: vi.fn(),
    rename: vi.fn(async () => true),
    remove: vi.fn(),
    markThreadDirty: vi.fn(),
    records: [
      {
        runtimeKey: 'thread-a',
        threadId: 'thread-a',
        runtime: activeRuntime,
        isRunning: false,
        initialMessages: [],
        initialPage: { hasMore: false, nextCursor: null },
      },
    ],
    activeRuntimeKey: 'thread-a',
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

async function renderRoute(value: ConversationsContextValue) {
  return renderWithProbeRouter(
    <ConversationsContext.Provider value={value}>
      <KnowledgeDocBridge>
        <ChatRuntimeViewProvider>
          <ChatRuntimeHost />
          <ChatPage
            sidebarCollapsed={false}
            onToggleSidebar={() => {}}
          />
        </ChatRuntimeViewProvider>
      </KnowledgeDocBridge>
    </ConversationsContext.Provider>,
    { initialEntries: ['/chat/thread-a'] },
  )
}

describe('ChatRoute', () => {
  it('renders the header, the assistant and no doc separator by default', async () => {
    await renderRoute(createValue())

    const header = screen.getByTestId('page-header')
    expect(within(header).getByText('Conversation A')).toBeInTheDocument()
    expect(
      within(header).getByText('内容由大模型生成，请注意甄别'),
    ).toBeInTheDocument()
    expect(screen.getByTestId('assistant')).toBeInTheDocument()
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    expect(screen.queryByTestId('knowledge-doc-panel')).not.toBeInTheDocument()
  })

  it('mounts the knowledge doc panel on command and adds a separator', async () => {
    const user = userEvent.setup()
    await renderRoute(createValue())

    await user.click(screen.getByRole('button', { name: 'Open knowledge doc' }))

    expect(screen.getByTestId('knowledge-doc-panel')).toBeInTheDocument()
    expect(screen.getAllByRole('separator')).toHaveLength(1)
    expect(
      screen.getByRole('button', { name: '收起知识文档面板' }),
    ).toBeInTheDocument()
  })

  it('keeps the panel open and follows the selected conversation', async () => {
    const user = userEvent.setup()
    const value = createValue()
    const view = await renderRoute(value)

    await user.click(screen.getByRole('button', { name: 'Open knowledge doc' }))
    view.rerenderUi(
      <ConversationsContext.Provider
        value={{ ...value, loadedThreadId: 'thread-b' }}
      >
        <KnowledgeDocBridge>
          <ChatRuntimeViewProvider>
            <ChatRuntimeHost />
            <ChatPage
              sidebarCollapsed={false}
              onToggleSidebar={() => {}}
            />
          </ChatRuntimeViewProvider>
        </KnowledgeDocBridge>
      </ConversationsContext.Provider>,
    )

    expect(screen.getByTestId('knowledge-doc-panel')).toHaveAttribute(
      'data-thread',
      'thread-b',
    )
  })

  it('closes the panel when the previous thread was deleted', async () => {
    const user = userEvent.setup()
    const value = createValue()
    const view = await renderRoute(value)

    await user.click(screen.getByRole('button', { name: 'Open knowledge doc' }))
    view.rerenderUi(
      <ConversationsContext.Provider
        value={{
          ...value,
          loadedThreadId: 'thread-b',
          conversations: [conversationB],
        }}
      >
        <KnowledgeDocBridge>
          <ChatRuntimeViewProvider>
            <ChatRuntimeHost />
            <ChatPage
              sidebarCollapsed={false}
              onToggleSidebar={() => {}}
            />
          </ChatRuntimeViewProvider>
        </KnowledgeDocBridge>
      </ConversationsContext.Provider>,
    )

    expect(screen.queryByTestId('knowledge-doc-panel')).not.toBeInTheDocument()
  })

  it('shows the fallback title for an unknown thread', async () => {
    await renderRoute(createValue({ conversations: [] }))

    expect(
      within(screen.getByTestId('page-header')).getByText('新会话'),
    ).toBeInTheDocument()
  })

  it('renders a busy placeholder while pending', async () => {
    const { container } = await renderRoute(createValue({ pending: true }))

    expect(screen.queryByTestId('assistant')).not.toBeInTheDocument()
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
  })

  it('does not detach the persistent runtime on unmount', async () => {
    const detachRuntime = vi.fn()
    const { unmount } = await renderRoute(createValue({ detachRuntime }))

    expect(screen.getByTestId('assistant')).toBeInTheDocument()
    unmount()
    expect(detachRuntime).not.toHaveBeenCalled()
  })
})
