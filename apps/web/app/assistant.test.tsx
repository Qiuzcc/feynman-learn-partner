import type { AssistantRuntime } from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Assistant } from './assistant'
import { KnowledgeDocProvider } from '@/components/chat/knowledge-doc-context'
import type { KnowledgeDocRun } from '@/lib/knowledge-doc-api'

const virtualOptions = vi.hoisted(() => ({
  limit: null as number | null,
  totalSize: null as number | null,
  hiddenIndex: null as number | null,
  lastOptions: null as null | {
    count: number
    getItemKey?: (index: number) => string | number
  },
}))

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (options: {
    count: number
    getItemKey?: (index: number) => string | number
  }) => {
    virtualOptions.lastOptions = options
    const size = virtualOptions.limit ?? options.count
    const indices = Array.from({ length: size }, (_, index) => index).filter(
      index => index !== virtualOptions.hiddenIndex,
    )
    return {
      getVirtualItems: () =>
        indices.map(index => ({
          index,
          key: options.getItemKey?.(index) ?? index,
          start: index * 160,
          size: 160,
        })),
      getTotalSize: () => virtualOptions.totalSize ?? options.count * 160,
      measureElement: () => {},
      scrollToIndex: () => {},
      range: { startIndex: 0, endIndex: Math.max(size - 1, 0) },
    }
  },
}))

const apiMocks = vi.hoisted(() => ({ getConversationMessages: vi.fn() }))

const kdMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
  revealKnowledgeDocRun: vi.fn(),
}))

vi.mock('@/lib/knowledge-doc-api', () => kdMocks)

vi.mock('@/lib/api', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  ...apiMocks,
}))

beforeEach(() => {
  virtualOptions.limit = null
  virtualOptions.totalSize = null
  virtualOptions.hiddenIndex = null
  virtualOptions.lastOptions = null
  apiMocks.getConversationMessages.mockReset()
  for (const mock of Object.values(kdMocks)) mock.mockReset()
  kdMocks.listKnowledgeDocRuns.mockResolvedValue([])
})

const initialMessages: UIMessage[] = [
  {
    id: 'message-user',
    role: 'user',
    parts: [{ type: 'text', text: 'Search DeepSeek news' }],
  },
  {
    id: 'message-assistant',
    role: 'assistant',
    parts: [
      { type: 'text', text: 'I found one result.' },
      {
        type: 'tool-web-search',
        toolCallId: 'call-1',
        state: 'output-available',
        input: { query: 'DeepSeek news' },
        output: { results: [] },
      },
    ],
  },
]

function makeKnowledgeDocRun(
  overrides: Partial<KnowledgeDocRun> = {},
): KnowledgeDocRun {
  return {
    runId: 'run-1',
    threadId: 'thread-a',
    status: 'suspended',
    stage: 'outline',
    outline: '# 标题\n## 章节',
    document: null,
    title: null,
    draft: null,
    result: null,
    error: null,
    anchorMessageId: 'message-assistant',
    hasAnchor: true,
    steps: [
      { id: 'extract-history', status: 'done' },
      { id: 'generate-outline', status: 'done' },
      { id: 'review-outline', status: 'waiting_user' },
      { id: 'generate-document', status: 'pending' },
      { id: 'review-document', status: 'pending' },
      { id: 'save-document', status: 'pending' },
    ],
    stats: { messageCount: 2, sourceCount: 1 },
    ...overrides,
  }
}

function renderAssistantWithProvider(runs: KnowledgeDocRun[]) {
  kdMocks.listKnowledgeDocRuns.mockResolvedValue(runs)
  return render(
    <KnowledgeDocProvider
      resourceId="resource-a"
      threadId="thread-a"
      onOpenPanel={vi.fn()}
    >
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: false, nextCursor: null }}
        onFinish={vi.fn()}
      />
    </KnowledgeDocProvider>,
  )
}

describe('Assistant', () => {
  it('renders the knowledge doc exchange after its anchor message', async () => {
    renderAssistantWithProvider([makeKnowledgeDocRun()])

    await waitFor(() =>
      expect(screen.getByText('知识文档')).toBeInTheDocument(),
    )
    const anchorText = screen.getByText('I found one result.')
    const cardTitle = screen.getByText('知识文档')
    expect(
      anchorText.compareDocumentPosition(cardTitle) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('renders a run without an anchor above the first message', async () => {
    renderAssistantWithProvider([
      makeKnowledgeDocRun({ anchorMessageId: null }),
    ])

    await waitFor(() =>
      expect(screen.getByText('知识文档')).toBeInTheDocument(),
    )
    const cardTitle = screen.getByText('知识文档')
    const firstMessage = screen.getByText('Search DeepSeek news')
    expect(
      cardTitle.compareDocumentPosition(firstMessage) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('renders no exchange card when the anchor is not in the thread', async () => {
    renderAssistantWithProvider([
      makeKnowledgeDocRun({ anchorMessageId: 'message-missing' }),
    ])

    await waitFor(() =>
      expect(kdMocks.listKnowledgeDocRuns).toHaveBeenCalled(),
    )
    expect(screen.queryByText('知识文档')).not.toBeInTheDocument()
  })

  it('renders seeded text and an inspectable completed tool call', async () => {
    const user = userEvent.setup()
    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: false, nextCursor: null }}
        onFinish={vi.fn()}
      />,
    )

    expect(screen.getByText('Search DeepSeek news')).toBeInTheDocument()
    expect(screen.getByText('I found one result.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '1 tool call' }))
    const toolTrigger = screen.getByRole('button', {
      name: /Used tool: web-search/,
    })
    await user.click(toolTrigger)

    const toolDetails = toolTrigger.closest('[data-slot="tool-fallback-root"]')
    expect(toolDetails).toHaveTextContent('query')
    expect(toolDetails).toHaveTextContent('DeepSeek news')
    expect(toolDetails).toHaveTextContent('results')
    expect(toolDetails).toHaveTextContent('[]')
  })

  it('renders a persisted error part after history reload', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorMessage = {
      id: 'message-error',
      role: 'assistant',
      parts: [
        {
          type: 'error',
          error: { name: 'Error', message: 'Model unavailable' },
        },
      ],
    } as unknown as UIMessage

    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={[errorMessage]}
        initialPage={{ hasMore: false, nextCursor: null }}
        onFinish={vi.fn()}
      />,
    )

    expect(screen.getByText('Error: Model unavailable')).toBeInTheDocument()
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining('Unsupported message part type: error'),
    )
  })

  it('exposes the active runtime for cancellation', () => {
    const onRuntimeReady = vi.fn<(runtime: AssistantRuntime) => void>()
    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: false, nextCursor: null }}
        onFinish={vi.fn()}
        onRuntimeReady={onRuntimeReady}
      />,
    )

    expect(onRuntimeReady).toHaveBeenCalledTimes(1)
    const runtime = onRuntimeReady.mock.calls[0]?.[0]
    expect(runtime?.thread.getState().messages).toHaveLength(2)
    expect(runtime?.thread.cancelRun).toEqual(expect.any(Function))
  })

  it('renders only the messages the virtualizer asks for', () => {
    virtualOptions.hiddenIndex = 1

    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: false, nextCursor: null }}
      />,
    )

    expect(screen.getByText('Search DeepSeek news')).toBeInTheDocument()
    expect(screen.queryByText('I found one result.')).not.toBeInTheDocument()
  })

  it('loads an older page when scrolled to the top', async () => {
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [
        {
          id: 'older',
          role: 'user',
          parts: [{ type: 'text', text: 'Older question' }],
        },
      ],
      hasMore: false,
      nextCursor: null,
    })

    const { container } = render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: true, nextCursor: '2026-01-01T00:00:00.000Z' }}
      />,
    )

    const viewport = container.querySelector(
      '[data-slot="aui_thread-viewport"]',
    )
    expect(viewport).not.toBeNull()
    fireEvent.scroll(viewport as Element, { target: { scrollTop: 0 } })

    await waitFor(() =>
      expect(apiMocks.getConversationMessages).toHaveBeenCalledWith(
        'resource-a',
        'thread-a',
        { limit: 50, before: '2026-01-01T00:00:00.000Z' },
      ),
    )
    expect(await screen.findByText('Older question')).toBeInTheDocument()
    expect(screen.getAllByText('Search DeepSeek news')).toHaveLength(1)
  })

  it('loads more when the content does not fill the viewport', async () => {
    virtualOptions.totalSize = 100
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [],
      hasMore: false,
      nextCursor: null,
    })

    const { unmount } = render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: true, nextCursor: '2026-01-01T00:00:00.000Z' }}
      />,
    )

    await waitFor(() =>
      expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1),
    )

    unmount()
    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: false, nextCursor: null }}
      />,
    )

    expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1)
  })

  it('ignores virtual items beyond the message count', () => {
    virtualOptions.limit = 2

    render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages.slice(0, 1)}
        initialPage={{ hasMore: false, nextCursor: null }}
      />,
    )

    expect(screen.getByText('Search DeepSeek news')).toBeInTheDocument()
  })

  it('keys virtual items by message id so a prepend keeps measurements attached', async () => {
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [
        {
          id: 'older',
          role: 'user',
          parts: [{ type: 'text', text: 'Older question' }],
        },
      ],
      hasMore: false,
      nextCursor: null,
    })

    const { container } = render(
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: true, nextCursor: '2026-01-01T00:00:00.000Z' }}
      />,
    )

    expect(virtualOptions.lastOptions?.getItemKey?.(0)).toBe('message-user')

    const viewport = container.querySelector(
      '[data-slot="aui_thread-viewport"]',
    )
    fireEvent.scroll(viewport as Element, { target: { scrollTop: 0 } })

    await waitFor(() =>
      expect(virtualOptions.lastOptions?.getItemKey?.(1)).toBe('message-user'),
    )
    expect(virtualOptions.lastOptions?.getItemKey?.(0)).toBe('older')
  })

  it('re-checks an under-filled viewport after layout changes', async () => {
    virtualOptions.totalSize = 400
    apiMocks.getConversationMessages.mockResolvedValue({
      messages: [],
      hasMore: false,
      nextCursor: null,
    })

    const renderTree = () => (
      <Assistant
        resourceId="resource-a"
        threadId="thread-a"
        initialMessages={initialMessages}
        initialPage={{ hasMore: true, nextCursor: '2026-01-01T00:00:00.000Z' }}
      />
    )
    const { rerender } = render(renderTree())

    expect(apiMocks.getConversationMessages).not.toHaveBeenCalled()

    virtualOptions.totalSize = 100
    rerender(renderTree())

    await waitFor(() =>
      expect(apiMocks.getConversationMessages).toHaveBeenCalledTimes(1),
    )
  })

  it('renders the context usage indicator in the composer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              usage: {
                enabled: true,
                messageTokens: 3420,
                messageThreshold: 6000,
                observationTokens: 0,
                observationThreshold: 40000,
                isCompacting: false,
                canCompact: true,
                lastObservedAt: null,
                generationCount: 0,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    try {
      render(
        <Assistant
          resourceId="resource-a"
          threadId="thread-a"
          initialMessages={initialMessages}
          initialPage={{ hasMore: false, nextCursor: null }}
          onFinish={vi.fn()}
        />,
      )

      expect(
        await screen.findByRole('button', { name: 'Context usage: 57%' }),
      ).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
