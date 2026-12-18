import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { testScope } from '@/test/scope'
import { useState } from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import { ChatPage } from '../pages/chat-page'
import { ChatRuntimeHost } from './chat-runtime-host'
import { ChatRuntimeViewProvider } from './chat-runtime-view-context'
import { ConversationsProvider } from '../conversations/conversations-provider'
import { KnowledgeDocBridge } from '../integrations/knowledge-doc-bridge'

const apiMocks = vi.hoisted(() => ({
  listConversations: vi.fn(),
  createConversation: vi.fn(),
  getConversationMessages: vi.fn(),
  renameConversation: vi.fn(),
  deleteConversation: vi.fn(),
  getWelcomeSuggestions: vi.fn(),
}))

vi.mock('../conversations/api', async importOriginal => ({
  ...(await importOriginal<typeof import('../conversations/api')>()),
  ...apiMocks,
  CONVERSATION_MESSAGES_PAGE_SIZE: 50,
}))

vi.mock('@/features/knowledge-doc/api', () => ({
  runApi: () => ({ listKnowledgeDocRuns: () => new Promise(() => {}) }),
}))

vi.mock('@/features/chat/assistant-ui/elements/context-usage.aui', () => ({
  ContextUsageIndicator: () => null,
}))

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 160,
        size: 160,
        measureElement: () => {},
        scrollToIndex: () => {},
      })),
    getTotalSize: () => count * 160,
    measureElement: () => {},
    scrollToIndex: () => {},
    range: { startIndex: 0, endIndex: Math.max(count - 1, 0) },
  }),
}))

const conversation = {
  id: 'thread-a',
  resourceId: 'resource-a',
  title: 'Conversation A',
  titleKind: 'generated',
  contextUsageLimit: 128_000,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function Harness() {
  const [showChat, setShowChat] = useState(true)
  return (
    <>
      <button type="button" onClick={() => setShowChat(value => !value)}>
        Toggle chat
      </button>
      {showChat ? (
        <ChatPage sidebarCollapsed={false} onToggleSidebar={() => {}} />
      ) : null}
    </>
  )
}

beforeEach(() => {
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.listConversations.mockResolvedValue([conversation])
  apiMocks.getConversationMessages.mockResolvedValue({
    messages: [
      {
        id: 'message-a',
        role: 'user',
        parts: [{ type: 'text', text: 'Persistent message' }],
      },
    ],
    hasMore: false,
    nextCursor: null,
  })
  apiMocks.getWelcomeSuggestions.mockResolvedValue(['帮我规划今天的任务'])
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('persistent runtime view integration', () => {
  it('renders a new user message creation time in the hover action bar', async () => {
    const user = userEvent.setup()
    const matches = HTMLElement.prototype.matches
    vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
      this: HTMLElement,
      selector: string,
    ) {
      return selector === ':hover' || matches.call(this, selector)
    })
    apiMocks.listConversations.mockResolvedValue([])
    apiMocks.createConversation.mockResolvedValue(conversation)
    let streamController:
      ReadableStreamDefaultController<Uint8Array> | undefined
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/chat/')) {
          return new Response(stream, {
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        return new Response(null, { status: 500 })
      }),
    )

    const { container } = await renderWithProbeRouter(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsProvider>
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <Harness />
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsProvider>
      </WorkspaceScopeProvider>,
      { initialEntries: ['/chat/new'] },
    )

    await user.type(
      screen.getByRole('textbox', { name: '消息输入框' }),
      '新消息',
    )
    await user.click(screen.getByRole('button', { name: '发送消息' }))

    const userMessage = await screen.findByText('新消息')
    const userMessageRoot = userMessage.closest(
      '[data-slot="aui_user-message-root"]',
    )
    expect(userMessageRoot).not.toBeNull()
    const viewport = userMessage.closest('[data-slot="aui_thread-viewport"]')
    expect(viewport).toContainElement(
      screen.getByRole('textbox', { name: '消息输入框' }),
    )
    expect(screen.queryByRole('list', { name: '使用流程' })).toBeNull()
    streamController?.close()
    await waitFor(() => {
      expect(container.querySelector('time')).not.toBeNull()
    })
    const dateTime = container.querySelector('time')?.getAttribute('datetime')
    expect(Number.isNaN(Date.parse(dateTime ?? ''))).toBe(false)
  })

  it('renders a welcome suggestion for a new conversation', async () => {
    apiMocks.listConversations.mockResolvedValue([])

    await renderWithProbeRouter(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsProvider>
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <Harness />
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsProvider>
      </WorkspaceScopeProvider>,
      { initialEntries: ['/chat/new'] },
    )

    expect(
      await screen.findByRole('button', { name: /帮我规划今天的任务/ }),
    ).toBeInTheDocument()
  })

  it('keeps suggestions mounted but hidden while the composer has text', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([])

    await renderWithProbeRouter(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsProvider>
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <Harness />
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsProvider>
      </WorkspaceScopeProvider>,
      { initialEntries: ['/chat/new'] },
    )

    const suggestion = await screen.findByRole('button', {
      name: /帮我规划今天的任务/,
    })
    expect(suggestion).toBeVisible()
    expect(screen.getByRole('list', { name: '使用流程' })).toBeVisible()

    await user.type(screen.getByRole('textbox', { name: '消息输入框' }), '你')

    expect(
      screen.queryByRole('button', { name: /帮我规划今天的任务/ }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /帮我规划今天的任务/, hidden: true }),
    ).toBeInTheDocument()
  })

  it('keeps rendered messages when the real chat view unmounts and remounts', async () => {
    const user = userEvent.setup()
    await renderWithProbeRouter(
      <WorkspaceScopeProvider scope={testScope}>
        <ConversationsProvider>
          <KnowledgeDocBridge>
            <ChatRuntimeViewProvider>
              <ChatRuntimeHost />
              <Harness />
            </ChatRuntimeViewProvider>
          </KnowledgeDocBridge>
        </ConversationsProvider>
      </WorkspaceScopeProvider>,
      { initialEntries: ['/chat/thread-a'] },
    )

    expect(await screen.findByText('Persistent message')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle chat' }))
    expect(screen.queryByText('Persistent message')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Toggle chat' }))

    expect(await screen.findByText('Persistent message')).toBeInTheDocument()
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1)
  })
})
