import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Conversation } from '@/features/chat/api'
import {
  ConversationsProvider,
  DRAFT_THREAD_ID,
  useConversations,
} from './conversations-provider'

const apiMocks = vi.hoisted(() => ({
  listConversations: vi.fn(),
  createConversation: vi.fn(),
  getConversation: vi.fn(),
  getConversationMessages: vi.fn(),
  renameConversation: vi.fn(),
  ensureAutoTitle: vi.fn(),
  deleteConversation: vi.fn(),
}))

vi.mock('@/features/chat/api', () => ({
  ...apiMocks,
  CONVERSATION_MESSAGES_PAGE_SIZE: 50,
}))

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

function message(id: string, text: string): UIMessage {
  return { id, role: 'user', parts: [{ type: 'text', text }] }
}

let order: string[]

function createRuntime(): AssistantRuntime {
  let running = true
  const listeners = new Set<() => void>()

  return {
    thread: {
      getState: () => ({ isRunning: running }),
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      cancelRun: () => {
        order.push('cancel')
        setTimeout(() => {
          order.push('settled')
          running = false
          for (const listener of listeners) listener()
        }, 0)
      },
    },
  } as unknown as AssistantRuntime
}

let activeRuntime: AssistantRuntime

function LocationProbe() {
  const { pathname } = useLocation()
  return <output data-testid="pathname">{pathname}</output>
}

function Probe() {
  const conversations = useConversations()
  const navigate = useNavigate()

  return (
    <div>
      <output data-testid="loaded">{conversations.loadedThreadId ?? ''}</output>
      <output data-testid="error">{conversations.error ?? ''}</output>
      <output data-testid="pending">{String(conversations.pending)}</output>
      <output data-testid="draft-thread" />
      <output data-testid="titles">
        {conversations.conversations.map(item => item.title).join('|')}
      </output>
      <button type="button" onClick={() => navigate('/chat/thread-b')}>
        external-b
      </button>
      <button type="button" onClick={() => navigate('/chat/new')}>
        external-draft
      </button>
      <button
        type="button"
        onClick={() =>
          void conversations.ensureDraftThread().then(id => {
            const output = screen.getByTestId('draft-thread')
            output.textContent = id
          })
        }
      >
        ensure-draft
      </button>
      <button type="button" onClick={() => conversations.create()}>
        create
      </button>
      <button type="button" onClick={() => conversations.select('thread-b')}>
        select-b
      </button>
      <button type="button" onClick={() => conversations.remove('thread-a')}>
        remove-a
      </button>
      <button
        type="button"
        onClick={() => void conversations.rename('thread-a', 'Renamed')}
      >
        rename
      </button>
      <button
        type="button"
        onClick={() =>
          void conversations.autoTitle('thread-a', [
            message('user-message', 'First question'),
          ])
        }
      >
        auto-title
      </button>
      <button
        type="button"
        onClick={() => conversations.registerRuntime(activeRuntime)}
      >
        register-runtime
      </button>
    </div>
  )
}

function renderProvider(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ConversationsProvider>
        <Probe />
      </ConversationsProvider>
      <LocationProbe />
    </MemoryRouter>,
  )
}

async function waitForLoaded(threadId: string) {
  await waitFor(() =>
    expect(screen.getByTestId('loaded')).toHaveTextContent(threadId),
  )
}

beforeEach(() => {
  window.localStorage.clear()
  order = []
  activeRuntime = createRuntime()
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.listConversations.mockResolvedValue([])
  apiMocks.createConversation.mockResolvedValue(conversationB)
  apiMocks.getConversationMessages.mockImplementation(
    async (_resourceId: string, threadId: string) => {
      order.push(`load:${threadId}`)
      return { messages: [], hasMore: false, nextCursor: null }
    },
  )
  apiMocks.renameConversation.mockResolvedValue(conversationA)
  apiMocks.ensureAutoTitle.mockResolvedValue(conversationA)
  apiMocks.deleteConversation.mockResolvedValue(undefined)
})

describe('ConversationsProvider', () => {
  it('resolves the stored thread, loads its history and navigates', async () => {
    window.localStorage.setItem('mastra-demo.selected-thread-id', 'thread-a')
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    renderProvider()

    await waitForLoaded('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(apiMocks.getConversationMessages).toHaveBeenCalledWith(
      expect.any(String),
      'thread-a',
      { limit: 50 },
    )
  })

  it('falls back to the first conversation when the stored id is gone', async () => {
    window.localStorage.setItem('mastra-demo.selected-thread-id', 'thread-zzz')
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    renderProvider()

    await waitForLoaded('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
  })

  it('opens a draft without creating a conversation when the list is empty', async () => {
    renderProvider()

    await waitForLoaded(DRAFT_THREAD_ID)
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
  })

  it('creates a formal conversation only once when the draft sends', async () => {
    const user = userEvent.setup()
    renderProvider()
    await waitForLoaded(DRAFT_THREAD_ID)

    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))
    await user.click(screen.getByRole('button', { name: 'ensure-draft' }))

    await waitFor(() =>
      expect(screen.getByTestId('draft-thread')).toHaveTextContent('thread-b'),
    )
    await waitForLoaded('thread-b')
    expect(apiMocks.createConversation).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('keeps new chat idempotent across repeated clicks', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    renderProvider()
    await waitForLoaded('thread-a')

    await user.click(screen.getByRole('button', { name: 'create' }))
    await user.click(screen.getByRole('button', { name: 'create' }))

    await waitForLoaded(DRAFT_THREAD_ID)
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
  })

  it('opens the draft when navigating back to its url', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    renderProvider()
    await waitForLoaded('thread-a')

    await user.click(screen.getByRole('button', { name: 'external-draft' }))

    await waitForLoaded(DRAFT_THREAD_ID)
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
  })

  it('stops and settles before selecting another conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    renderProvider()
    await waitForLoaded('thread-a')
    order = []
    await user.click(screen.getByRole('button', { name: 'register-runtime' }))
    await user.click(screen.getByRole('button', { name: 'select-b' }))
    await waitForLoaded('thread-b')

    expect(order).toEqual(['cancel', 'settled', 'load:thread-b'])
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('keeps the current conversation when a transition fails', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages
      .mockResolvedValueOnce({ messages: [], hasMore: false, nextCursor: null })
      .mockRejectedValueOnce(new Error('History unavailable'))

    renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'select-b' }))

    expect(await screen.findByTestId('error')).toHaveTextContent(
      'History unavailable',
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
  })

  it('replaces the url back to the loaded thread when an external navigation fails to load', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.getConversationMessages
      .mockResolvedValueOnce({ messages: [], hasMore: false, nextCursor: null })
      .mockRejectedValueOnce(new Error('History unavailable'))

    renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'external-b' }))

    await waitFor(() =>
      expect(screen.getByTestId('pathname')).toHaveTextContent(
        '/chat/thread-a',
      ),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')
    expect(screen.getByTestId('error')).toHaveTextContent('History unavailable')
  })

  it('stops and settles before deleting and picks the next conversation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValueOnce([conversationB])
    // 这条用例只看删除前的 settle 顺序，消息加载不记入 order。
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [],
      hasMore: false,
      nextCursor: null,
    })
    apiMocks.deleteConversation.mockImplementation(async () => {
      order.push('delete')
    })

    renderProvider()
    await waitForLoaded('thread-a')
    order = []
    await user.click(screen.getByRole('button', { name: 'register-runtime' }))
    await user.click(screen.getByRole('button', { name: 'remove-a' }))
    await waitForLoaded('thread-b')

    expect(order).toEqual(['cancel', 'settled', 'delete'])
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('opens a draft when the last conversation is deleted', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA])
      .mockResolvedValueOnce([])

    renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'remove-a' }))
    await waitForLoaded(DRAFT_THREAD_ID)

    expect(apiMocks.deleteConversation).toHaveBeenCalledWith(
      expect.any(String),
      'thread-a',
    )
    expect(apiMocks.createConversation).not.toHaveBeenCalled()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
  })

  it('keeps the draft open when another conversation is deleted', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations
      .mockResolvedValueOnce([conversationA, conversationB])
      .mockResolvedValueOnce([conversationB])
    renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'create' }))
    await waitForLoaded(DRAFT_THREAD_ID)
    await waitFor(() =>
      expect(screen.getByTestId('pending')).toHaveTextContent('false'),
    )

    await user.click(screen.getByRole('button', { name: 'remove-a' }))

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Conversation B'),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent(DRAFT_THREAD_ID)
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/new')
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1)
  })

  it('renames without stopping generation', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.renameConversation.mockResolvedValue({
      ...conversationA,
      title: 'Renamed',
    })

    renderProvider()
    await waitForLoaded('thread-a')
    order = []
    await user.click(screen.getByRole('button', { name: 'register-runtime' }))
    await user.click(screen.getByRole('button', { name: 'rename' }))

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Renamed'),
    )
    expect(order).toEqual([])
  })

  it('requests an automatic title only once per thread', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.ensureAutoTitle.mockResolvedValue({
      ...conversationA,
      title: 'First question',
    })

    renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'auto-title' }))
    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('First question'),
    )
    await user.click(screen.getByRole('button', { name: 'auto-title' }))

    expect(apiMocks.ensureAutoTitle).toHaveBeenCalledTimes(1)
    expect(apiMocks.ensureAutoTitle).toHaveBeenCalledWith(
      expect.any(String),
      'thread-a',
      'First question',
    )
  })

  it('skips automatic titles for manually renamed threads', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA])
    apiMocks.renameConversation.mockResolvedValue({
      ...conversationA,
      title: 'Manual title',
    })

    renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'rename' }))
    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Manual title'),
    )
    await user.click(screen.getByRole('button', { name: 'auto-title' }))

    expect(apiMocks.ensureAutoTitle).not.toHaveBeenCalled()
  })

  it('applies a late title to the thread it belongs to', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])
    apiMocks.ensureAutoTitle.mockResolvedValue({
      ...conversationA,
      title: 'Late title',
    })

    renderProvider()
    await waitForLoaded('thread-a')
    await user.click(screen.getByRole('button', { name: 'select-b' }))
    await waitForLoaded('thread-b')
    await user.click(screen.getByRole('button', { name: 'auto-title' }))

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Late title'),
    )
    expect(screen.getByTestId('loaded')).toHaveTextContent('thread-b')
  })

  it('loads the thread named in the url', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    renderProvider('/chat/thread-b')

    await waitForLoaded('thread-b')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-b')
  })

  it('replaces an unknown thread id with the loaded one', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    renderProvider('/chat/thread-zzz')

    await waitForLoaded('thread-a')
    expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
    expect(screen.getByTestId('error')).toBeEmptyDOMElement()
  })

  it('does not load anything on the knowledge route', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    renderProvider('/knowledge')

    await waitFor(() =>
      expect(screen.getByTestId('titles')).toHaveTextContent('Conversation A'),
    )
    expect(apiMocks.getConversationMessages).not.toHaveBeenCalled()
    expect(screen.getByTestId('loaded')).toBeEmptyDOMElement()
    expect(screen.getByTestId('pathname')).toHaveTextContent('/knowledge')
  })

  it('does not reload when the url already matches', async () => {
    apiMocks.listConversations.mockResolvedValue([conversationA, conversationB])

    const { rerender } = renderProvider('/chat/thread-a')
    await waitForLoaded('thread-a')

    rerender(
      <MemoryRouter initialEntries={['/chat/thread-a']}>
        <ConversationsProvider>
          <Probe />
        </ConversationsProvider>
        <LocationProbe />
      </MemoryRouter>,
    )

    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1)
  })
})
