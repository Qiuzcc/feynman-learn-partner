import type { AssistantRuntime } from '@assistant-ui/react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import type { AssistantProps } from '@/features/chat/assistant'
import { useKnowledgeDocContext } from '@/features/knowledge-doc/knowledge-doc-context'
import type { Conversation } from '@/features/chat/api'
import { ChatRoute } from './chat-page'
import {
  ConversationsContext,
  type ConversationsContextValue,
} from './conversations-provider'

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

const conversationA: Conversation = {
  id: 'thread-a',
  resourceId: 'resource-a',
  title: 'Conversation A',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const conversationB: Conversation = {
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
      <button
        type="button"
        onClick={() => props.onRuntimeReady?.(activeRuntime)}
      >
        Register runtime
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
    registerRuntime: vi.fn(),
    autoTitle: vi.fn(async () => {}),
    ...overrides,
  }
}

function renderRoute(value: ConversationsContextValue) {
  return render(
    <MemoryRouter initialEntries={['/chat/thread-a']}>
      <ConversationsContext.Provider value={value}>
        <Routes>
          <Route
            path="/chat/:threadId"
            element={
              <ChatRoute
                AssistantComponent={FakeAssistant}
                sidebarCollapsed={false}
                onToggleSidebar={() => {}}
              />
            }
          />
        </Routes>
      </ConversationsContext.Provider>
    </MemoryRouter>,
  )
}

describe('ChatRoute', () => {
  it('renders the header, the assistant and no doc separator by default', () => {
    renderRoute(createValue())

    const header = screen.getByTestId('chat-header')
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
    renderRoute(createValue())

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
    const { rerender } = renderRoute(value)

    await user.click(screen.getByRole('button', { name: 'Open knowledge doc' }))
    rerender(
      <MemoryRouter initialEntries={['/chat/thread-b']}>
        <ConversationsContext.Provider
          value={{ ...value, loadedThreadId: 'thread-b' }}
        >
          <Routes>
            <Route
              path="/chat/:threadId"
              element={
                <ChatRoute
                  AssistantComponent={FakeAssistant}
                  sidebarCollapsed={false}
                  onToggleSidebar={() => {}}
                />
              }
            />
          </Routes>
        </ConversationsContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.getByTestId('knowledge-doc-panel')).toHaveAttribute(
      'data-thread',
      'thread-b',
    )
  })

  it('closes the panel when the previous thread was deleted', async () => {
    const user = userEvent.setup()
    const value = createValue()
    const { rerender } = renderRoute(value)

    await user.click(screen.getByRole('button', { name: 'Open knowledge doc' }))
    rerender(
      <MemoryRouter initialEntries={['/chat/thread-b']}>
        <ConversationsContext.Provider
          value={{
            ...value,
            loadedThreadId: 'thread-b',
            conversations: [conversationB],
          }}
        >
          <Routes>
            <Route
              path="/chat/:threadId"
              element={
                <ChatRoute
                  AssistantComponent={FakeAssistant}
                  sidebarCollapsed={false}
                  onToggleSidebar={() => {}}
                />
              }
            />
          </Routes>
        </ConversationsContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.queryByTestId('knowledge-doc-panel')).not.toBeInTheDocument()
  })

  it('shows the fallback title for an unknown thread', () => {
    renderRoute(createValue({ conversations: [] }))

    expect(
      within(screen.getByTestId('chat-header')).getByText('新会话'),
    ).toBeInTheDocument()
  })

  it('renders a busy placeholder while pending', () => {
    const { container } = renderRoute(createValue({ pending: true }))

    expect(screen.queryByTestId('assistant')).not.toBeInTheDocument()
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
  })

  it('clears the registered runtime on unmount', async () => {
    const user = userEvent.setup()
    const registerRuntime = vi.fn()
    const { unmount } = renderRoute(createValue({ registerRuntime }))

    await user.click(screen.getByRole('button', { name: 'Register runtime' }))
    expect(registerRuntime).toHaveBeenLastCalledWith(activeRuntime)

    unmount()
    expect(registerRuntime).toHaveBeenLastCalledWith(null)
  })
})
