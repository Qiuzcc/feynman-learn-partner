import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UIMessage } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { KnowledgeDocProvider } from '@/features/knowledge-doc/knowledge-doc-context'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { Assistant } from './assistant'
import { renderableMessages } from './renderable-messages'

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (options: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: options.count }, (_, index) => ({
        index,
        key: index,
        start: index * 160,
        size: 160,
      })),
    getTotalSize: () => options.count * 160,
    measureElement: () => {},
    scrollToIndex: () => {},
    range: { startIndex: 0, endIndex: Math.max(options.count - 1, 0) },
  }),
}))

const apiMocks = vi.hoisted(() => ({ getConversationMessages: vi.fn() }))

const kdMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
}))

vi.mock('@/features/knowledge-doc/api', () => kdMocks)

vi.mock('@/features/chat/api', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/chat/api')>()),
  ...apiMocks,
}))

beforeEach(() => {
  apiMocks.getConversationMessages.mockReset()
  apiMocks.getConversationMessages.mockResolvedValue({
    messages: [],
    hasMore: false,
    nextCursor: null,
  })
  for (const mock of Object.values(kdMocks)) mock.mockReset()
  kdMocks.listKnowledgeDocRuns.mockResolvedValue([])
  kdMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
  kdMocks.getKnowledgeDocRun.mockResolvedValue({
    runId: 'run-1',
    threadId: 'thread-a',
    status: 'running',
    stage: 'outline',
    outline: null,
    document: null,
    title: null,
    draft: null,
    result: null,
    error: null,
    anchorMessageId: null,
    hasAnchor: true,
    steps: [],
    stats: { messageCount: null, sourceCount: 0 },
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            usage: {
              enabled: true,
              messageTokens: 0,
              messageThreshold: 6000,
              observationTokens: 0,
              observationThreshold: 40000,
              isCompacting: false,
              canCompact: false,
              lastObservedAt: null,
              generationCount: 0,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    ),
  )
})

function AssistantHarness({
  initialMessages,
  threadId,
  canStartRun = true,
}: {
  initialMessages: UIMessage[]
  threadId: string
  canStartRun?: boolean
}) {
  const runtime = useChatRuntime({
    id: threadId,
    messages: renderableMessages(initialMessages),
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Assistant
        resourceId="resource-a"
        threadId={threadId}
        initialPage={{ hasMore: false, nextCursor: null }}
        canStartRun={canStartRun}
      />
    </AssistantRuntimeProvider>
  )
}

function renderAssistant(
  initialMessages: UIMessage[] = [],
  threadId: string | null = 'thread-a',
  canStartRun = true,
) {
  return render(
    <KnowledgeDocProvider
      resourceId="resource-a"
      threadId={threadId}
      onOpenPanel={vi.fn()}
    >
      <AssistantHarness
        initialMessages={initialMessages}
        threadId={threadId ?? 'new'}
        canStartRun={canStartRun}
      />
    </KnowledgeDocProvider>,
  )
}

describe('Assistant slash command', () => {
  it('disables the composer and shows the reason at the run limit', () => {
    renderAssistant([], 'thread-a', false)

    expect(screen.getByLabelText('Message input')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
    expect(
      screen.getByText('已有 3 个会话正在生成，请先停止其中一个会话后再发送。'),
    ).toBeInTheDocument()
  })

  it('shows a disabled command in a draft without loading knowledge doc runs', async () => {
    const user = userEvent.setup()
    renderAssistant([], null)

    const input = screen.getByLabelText('Message input')
    await user.type(input, '/')

    const item = (await screen.findByText('生成知识文档')).closest('button')
    expect(item).toBeDisabled()
    await user.click(item!)
    expect(kdMocks.listKnowledgeDocRuns).not.toHaveBeenCalled()
    expect(kdMocks.startKnowledgeDocRun).not.toHaveBeenCalled()
    expect(input).toHaveValue('/')
  })

  it('disables the knowledge doc command when message history is empty', async () => {
    const user = userEvent.setup()
    renderAssistant()

    const input = screen.getByLabelText('Message input')
    await user.type(input, '/')

    const item = (await screen.findByText('生成知识文档')).closest('button')
    expect(item).toBeDisabled()
    await user.click(item!)

    expect(kdMocks.startKnowledgeDocRun).not.toHaveBeenCalled()
    expect(input).toHaveValue('/')
  })

  it('executes the knowledge doc command and clears the trigger text', async () => {
    const user = userEvent.setup()
    renderAssistant([
      { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Hello' }] },
    ])

    const input = screen.getByLabelText('Message input')
    await user.type(input, '/')

    const item = (await screen.findByText('生成知识文档')).closest('button')
    expect(item).toBeEnabled()
    await user.click(item!)

    expect(kdMocks.startKnowledgeDocRun).toHaveBeenCalledWith(
      'resource-a',
      'thread-a',
    )
    expect(input).toHaveValue('')
  })

  it('does not show the command popover for plain text', async () => {
    const user = userEvent.setup()
    renderAssistant()

    const input = screen.getByLabelText('Message input')
    await user.type(input, '你好')

    expect(screen.queryByText('生成知识文档')).not.toBeInTheDocument()
    expect(input).toHaveValue('你好')
  })
})
