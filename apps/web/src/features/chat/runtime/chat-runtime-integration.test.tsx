import type { UIMessage } from 'ai'
import { ConversationApiError } from '@/lib/http/request'
import { useConversations } from '../conversations/conversations-context'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { testScope } from '@/test/scope'
import { useState } from 'react'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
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
  forkConversation: vi.fn(),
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

const docApi = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  cancelKnowledgeDocRun: vi.fn(),
}))

vi.mock('@/features/knowledge-doc/api', () => ({
  runApi: () => docApi,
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
  const { activeRuntimeKey, records } = useConversations()
  const active = records.find(r => r.runtimeKey === activeRuntimeKey)
  const [showChat, setShowChat] = useState(true)
  return (
    <>
      <span
        data-testid="binding"
        data-key={active?.runtimeKey}
        data-thread={active?.threadId}
      />
      <button type="button" onClick={() => setShowChat(value => !value)}>
        Toggle chat
      </button>
      {showChat ? (
        <ChatPage sidebarCollapsed={false} onToggleSidebar={() => {}} />
      ) : null}
    </>
  )
}

function renderChat(path: string, scope = testScope) {
  return renderWithProbeRouter(
    <WorkspaceScopeProvider scope={scope}>
      <ConversationsProvider>
        <KnowledgeDocBridge>
          <ChatRuntimeViewProvider>
            <ChatRuntimeHost />
            <Harness />
          </ChatRuntimeViewProvider>
        </KnowledgeDocBridge>
      </ConversationsProvider>
    </WorkspaceScopeProvider>,
    { initialEntries: [path] },
  )
}

function captureChatRequests() {
  const requests: { replaceFromMessageId?: string }[] = []
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes('/chat/'))
        return new Response(null, { status: 500 })
      requests.push(JSON.parse(String(init?.body)))
      return new Response('data: [DONE]\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      })
    },
  )
  return requests
}

function showMessageActions() {
  const matches = HTMLElement.prototype.matches
  vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
    this: HTMLElement,
    selector: string,
  ) {
    return selector === ':hover' || matches.call(this, selector)
  })
}

beforeEach(() => {
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  docApi.listKnowledgeDocRuns.mockResolvedValue([])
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
  it('blocks only conflicting writes and allows typing during fork', async () => {
    const user = userEvent.setup()
    const requests = captureChatRequests()
    showMessageActions()
    const fork = Promise.withResolvers<never>()
    apiMocks.forkConversation.mockReturnValueOnce(fork.promise)
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [
        {
          id: 'reply',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Answer' }],
        },
      ],
      hasMore: false,
      nextCursor: null,
    })
    await renderChat('/chat/thread-a')
    const input = (await screen.findByLabelText(
      '消息输入框',
    )) as HTMLTextAreaElement
    await user.click(await screen.findByRole('button', { name: 'Fork' }))
    expect(input).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Fork' })).toHaveAttribute(
        'aria-busy',
        'true',
      ),
    )
    expect(input).toBeEnabled()
    await user.type(input, 'draft')
    expect(screen.getByRole('button', { name: '发送消息' })).toBeDisabled()
    fireEvent.submit(input.form!)
    expect(requests).toHaveLength(0)
    fork.reject(Error('failed'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '发送消息' })).toBeEnabled(),
    )
    expect(input).toHaveValue('draft')
  })
  it('does not queue a chat draft and only sends once after cancellation', async () => {
    const user = userEvent.setup()
    const run = {
      runId: 'run',
      threadId: conversation.id,
      status: 'running',
      stage: 'outline',
      steps: [],
      stats: { messageCount: 1 },
      anchorMessageId: 'message-a',
      hasAnchor: true,
    }
    docApi.listKnowledgeDocRuns.mockResolvedValue([run])
    docApi.cancelKnowledgeDocRun.mockResolvedValue({
      ...run,
      status: 'cancelled',
      stage: null,
    })
    const requests = captureChatRequests()
    await renderChat('/chat/thread-a')
    const discard = await screen.findByRole('button', { name: '放弃生成' })
    const input = screen.getByLabelText('消息输入框') as HTMLTextAreaElement
    await user.type(input, '下一条{Enter}消息')
    fireEvent.submit(input.form!)
    expect(requests).toHaveLength(0)
    await user.click(discard)
    const send = screen.getByRole('button', { name: '发送消息' })
    await waitFor(() => expect(send).toBeEnabled())
    expect(requests).toHaveLength(0)
    expect(input).toHaveValue('下一条\n消息')
    await user.click(send)
    await waitFor(() => expect(requests).toHaveLength(1))
  })

  it.each(['enter', 'button', 'cancel'])(
    'uses the latest user message as the replacement only for an edit (%s)',
    async mode => {
      const user = userEvent.setup()
      showMessageActions()
      apiMocks.getConversationMessages.mockResolvedValue({
        messages: [
          { id: 'first', role: 'user', parts: [{ type: 'text', text: 'Old' }] },
          {
            id: 'reply',
            role: 'assistant',
            parts: [{ type: 'text', text: 'Answer' }],
          },
          {
            id: 'latest',
            role: 'user',
            parts: [{ type: 'text', text: 'Latest' }],
          },
        ],
        hasMore: false,
        nextCursor: null,
      })
      const requests = captureChatRequests()
      await renderChat('/chat/thread-a')
      await screen.findByText('Latest')
      await user.click(screen.getByRole('button', { name: '编辑' }))
      const editor = screen.getByDisplayValue('Latest')
      await user.type(editor, ' updated')
      if (mode === 'cancel') {
        await user.click(screen.getByRole('button', { name: '取消' }))
        await user.type(screen.getByLabelText('消息输入框'), 'New{Enter}')
      } else if (mode === 'enter') {
        await user.keyboard('{Enter}')
      } else {
        await user.click(screen.getByRole('button', { name: '更新' }))
      }
      await waitFor(() => expect(requests).toHaveLength(1))
      expect(requests[0].replaceFromMessageId).toBe(
        mode === 'cancel' ? undefined : 'latest',
      )
    },
  )

  it('renders a new user message creation time in the hover action bar', async () => {
    const user = userEvent.setup()
    showMessageActions()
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

    const { container } = await renderChat('/chat/new')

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

  it.each(['anonymous', 'member'] as const)(
    '%s fills and focuses welcome prompts until explicit send',
    async kind => {
      const user = userEvent.setup()
      apiMocks.listConversations.mockResolvedValue([])
      apiMocks.createConversation.mockResolvedValue(conversation)
      const requests = captureChatRequests()
      await renderChat('/chat/new', { ...testScope, kind })
      const input = await screen.findByLabelText('消息输入框')
      const group = await screen.findByRole('group', { name: '推荐问题' })
      const button = (await within(group).findAllByRole('button'))[0]!
      const prompt = button.textContent
      const before = apiMocks.getWelcomeSuggestions.mock.calls.length
      await user.click(button)
      expect(input).toHaveValue(prompt)
      expect(input).toHaveFocus()
      await user.clear(input)
      button.focus()
      await user.keyboard('{Enter}')
      expect(input).toHaveValue(prompt)
      expect(input).toHaveFocus()
      expect(apiMocks.createConversation).not.toHaveBeenCalled()
      expect(requests).toHaveLength(0)
      expect(apiMocks.getWelcomeSuggestions).toHaveBeenCalledTimes(before)
      await user.clear(input)
      await user.type(input, '改写后的问题')
      await user.click(screen.getByRole('button', { name: '发送消息' }))
      await waitFor(() => expect(requests).toHaveLength(1))
      expect(apiMocks.createConversation).toHaveBeenCalledOnce()
      expect(requests[0]).toMatchObject({
        messages: [
          { role: 'user', parts: [{ type: 'text', text: '改写后的问题' }] },
        ],
      })
    },
  )

  it.each(['quota', 'typing', 'disconnect'])(
    'preserves a rejected first draft: %s',
    async mode => {
      const user = userEvent.setup()
      const creation = Promise.withResolvers<never>()
      apiMocks.listConversations.mockResolvedValue([])
      apiMocks.createConversation
        .mockReturnValueOnce(creation.promise)
        .mockResolvedValue(conversation)
      const requests = captureChatRequests()
      await renderChat('/chat/new', { ...testScope, kind: 'anonymous' })
      const input = await screen.findByLabelText('消息输入框')
      await user.type(input, 'original{Enter}')
      await waitFor(() =>
        expect(apiMocks.createConversation).toHaveBeenCalledOnce(),
      )
      if (mode === 'typing') await user.type(input, 'new text')
      creation.reject(
        mode === 'disconnect'
          ? new TypeError('offline')
          : new ConversationApiError('limit', 429, undefined, undefined, {
              error: 'public_quota_exhausted',
              service: 'model',
              code: 'public_quota_exhausted',
              scope: 'user',
            }),
      )
      if (mode === 'typing') {
        await screen.findAllByRole('alert')
        expect(input).toHaveValue('new text')
        expect(screen.getByText('original')).toBeVisible()
      } else {
        await waitFor(() => expect(input).toHaveValue('original'))
        expect(screen.queryByText('original', { selector: 'p' })).toBeNull()
      }
      if (mode === 'disconnect')
        expect(apiMocks.listConversations).toHaveBeenCalledTimes(2)
      expect(requests).toHaveLength(0)
      expect(apiMocks.createConversation).toHaveBeenCalledOnce()
      await user.click(screen.getByRole('button', { name: '发送消息' }))
      await waitFor(() => expect(requests).toHaveLength(1))
    },
  )

  it('keeps one live binding through draft promotion', async () => {
    apiMocks.listConversations.mockResolvedValue([])
    apiMocks.createConversation.mockResolvedValue(conversation)
    const requests = captureChatRequests()
    const user = userEvent.setup()
    await renderChat('/chat/new')
    const input = await screen.findByLabelText('消息输入框')
    const binding = screen.getByTestId('binding')
    const key = binding.dataset.key
    expect(key).toBeTruthy()
    await user.type(input, 'hello')
    await user.click(screen.getByRole('button', { name: '发送消息' }))
    await waitFor(() => expect(requests).toHaveLength(1))
    expect(binding.dataset.thread).toBe(conversation.id)
    expect(binding.dataset.key).toBe(key)
    expect(apiMocks.createConversation).toHaveBeenCalledOnce()
  })

  it('keeps suggestions mounted but hidden while the composer has text', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([])

    await renderChat('/chat/new')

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

  it('hides suggestions until the last attachment is removed from a blank draft', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([])
    await renderChat('/chat/new')
    const choice = { name: /帮我规划今天的任务/ }
    const suggestion = await screen.findByRole('button', choice)
    const input = screen.getByRole('textbox', { name: '消息输入框' })
    const files = ['a.txt', 'b.txt'].map(
      name => new File(['text'], name, { type: 'text/plain' }),
    )
    fireEvent.paste(input, { clipboardData: { files } })
    const removeA = await screen.findByRole('button', { name: /移除 a.txt/ })
    const removeB = await screen.findByRole('button', { name: /移除 b.txt/ })
    expect(screen.queryByRole('button', choice)).toBeNull()
    await user.click(removeA)
    expect(screen.queryByRole('button', choice)).toBeNull()
    await user.click(removeB)
    expect(await screen.findByRole('button', choice)).toBe(suggestion)
  })

  it('waits for committed input before hiding welcome suggestions', async () => {
    const user = userEvent.setup()
    apiMocks.listConversations.mockResolvedValue([])
    await renderChat('/chat/new')
    const choice = { name: /帮我规划今天的任务/ }
    const suggestion = await screen.findByRole('button', choice)
    const input = screen.getByRole('textbox', { name: '消息输入框' })
    await user.click(input)
    fireEvent.keyDown(input, { key: 'Process', isComposing: true })
    fireEvent.compositionStart(input)
    fireEvent.input(input, { target: { value: 'ni' }, isComposing: true })
    expect(screen.getByRole('button', choice)).toBe(suggestion)

    fireEvent.input(input, { target: { value: '你' }, isComposing: true })
    fireEvent.compositionEnd(input, { data: '你' })
    expect(screen.queryByRole('button', choice)).toBeNull()
    fireEvent.compositionStart(input)
    fireEvent.input(input, { target: { value: '你hao' }, isComposing: true })
    expect(screen.queryByRole('button', choice)).toBeNull()
    fireEvent.input(input, { target: { value: '你' }, isComposing: true })
    fireEvent.compositionEnd(input, { data: '' })
    await user.clear(input)
    expect(screen.getByRole('button', choice)).toBe(suggestion)
  })

  it('keeps rendered messages when the real chat view unmounts and remounts', async () => {
    const user = userEvent.setup()
    await renderChat('/chat/thread-a')

    expect(await screen.findByText('Persistent message')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle chat' }))
    expect(screen.queryByText('Persistent message')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Toggle chat' }))

    expect(await screen.findByText('Persistent message')).toBeInTheDocument()
    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1)
  })
})

it.each(['quota', 'search', 'duplicate', 'disconnect'])(
  '游客编辑遇到 %s 时保留原回复或读取已接受的消息',
  async mode => {
    showMessageActions()
    const user = userEvent.setup()
    const old = [
      {
        id: 'question',
        role: 'user',
        parts: [{ type: 'text', text: 'Original' }],
      },
      {
        id: 'reply',
        role: 'assistant',
        parts: [{ type: 'text', text: 'OriginalAnswer' }],
      },
    ]
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: old,
      hasMore: false,
      nextCursor: null,
    })
    const send = vi.fn(async (init: RequestInit) => {
      const { messages } = JSON.parse(String(init.body))
      if (mode === 'quota' || mode === 'search')
        return Response.json(
          {
            code: 'public_quota_exhausted',
            error: 'public_quota_exhausted',
            scope: 'user',
            service: mode === 'search' ? 'search' : 'model',
          },
          { status: 429 },
        )
      apiMocks.getConversationMessages.mockResolvedValue({
        messages: [
          ...messages,
          {
            id: 'saved',
            role: 'assistant',
            parts: [{ type: 'text', text: 'ServerAnswer' }],
          },
        ],
        hasMore: false,
        nextCursor: null,
      })
      if (mode === 'disconnect') throw new TypeError('disconnected')
      return Response.json(
        { code: 'message_already_accepted', error: 'message_already_accepted' },
        { status: 409 },
      )
    })
    vi.stubGlobal(
      'fetch',
      async (input: RequestInfo | URL, init: RequestInit) =>
        String(input).includes('/chat/')
          ? send(init)
          : new Response(null, { status: 500 }),
    )
    await renderChat('/chat/thread-a', { ...testScope, kind: 'anonymous' })
    await screen.findByText('OriginalAnswer')
    await user.click(screen.getByRole('button', { name: '编辑' }))
    await user.type(screen.getByDisplayValue('Original'), ' revised{Enter}')
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    if (mode === 'search') {
      await user.click(
        await screen.findByRole('button', { name: '改用普通对话' }),
      )
      await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
      const retried = JSON.parse(String(send.mock.calls[1]![0].body))
      expect(retried.replaceFromMessageId).toBe('question')
      expect(retried.disableSearch).toBe(true)
      expect(retried.messages[0].parts[0].text).toBe('Original revised')
      expect(retried.messages[0].id).not.toBe('question')
      return
    }
    if (mode === 'quota') {
      await screen.findByText('OriginalAnswer')
      await waitFor(() =>
        expect(screen.getByLabelText('消息输入框')).toHaveValue(
          'Original revised',
        ),
      )
      expect(screen.getByText('Original')).toBeVisible()
    } else {
      await screen.findByText('ServerAnswer')
      expect(screen.queryByText('OriginalAnswer')).toBeNull()
    }
    expect(send).toHaveBeenCalledTimes(1)
  },
)

vi.mock(
  '@/features/chat/conversations/organization-api',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/features/chat/conversations/organization-api')
    >()),
    ...(await import('@/test/sidebar-api')),
  }),
)

it('成员重试失败回复会重新提交原消息且保留新草稿', async () => {
  const user = userEvent.setup()
  const sent: UIMessage[] = []
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes('/chat/'))
        return new Response(null, { status: 500 })
      sent.push(JSON.parse(String(init?.body)).messages[0])
      return sent.length === 1
        ? Response.json({ error: 'internal_error' }, { status: 503 })
        : new Response('data: [DONE]\n\n', {
            headers: { 'content-type': 'text/event-stream' },
          })
    },
  )
  await renderChat('/chat/thread-a', { ...testScope, kind: 'member' })
  const input = await screen.findByLabelText('消息输入框')
  await user.type(input, 'question{Enter}')
  const retry = await screen.findByRole('button', { name: '重新生成' })
  await user.type(input, 'draft')
  await user.click(retry)
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]?.id).toBe(sent[0]?.id)
  expect(input).toHaveValue('draft')
})
