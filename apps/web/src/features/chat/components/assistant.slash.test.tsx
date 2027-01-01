import { RUN_LIMIT_MESSAGE } from '@/features/chat/conversations/chat-runtime-registry'
import { WorkspaceScopeProvider } from '@/components/workspace/workspace-scope'
import { renderWithProbeRouter } from '@/test/router'
import { testScope } from '@/test/scope'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UIMessage } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { KnowledgeDocProvider } from '@/features/knowledge-doc/knowledge-doc-context'
import { useChatRuntime } from '@assistant-ui/ai-sdk'
import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { Assistant, type AssistantProps } from './assistant'
import { renderableMessages } from '../messages/renderable-messages'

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

const apiMocks = vi.hoisted(() => ({
  getConversationMessages: vi.fn(),
  getContextUsage: vi.fn(),
  compactContext: vi.fn(),
}))

const kdMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  cancelKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
}))

vi.mock('@/features/knowledge-doc/api', () => ({ runApi: () => kdMocks }))

vi.mock('@/features/chat/conversations/api', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/features/chat/conversations/api')
  >()),
  ...apiMocks,
}))

beforeEach(() => {
  apiMocks.getContextUsage.mockReset().mockResolvedValue({
    messageTokens: 24_000,
    observationTokens: 8_000,
    canCompact: true,
  })
  apiMocks.compactContext.mockReset()
  apiMocks.getConversationMessages.mockReset()
  apiMocks.getConversationMessages.mockResolvedValue({
    messages: [],
    hasMore: false,
    nextCursor: null,
  })
  for (const mock of Object.values(kdMocks)) mock.mockReset()
  kdMocks.listKnowledgeDocRuns.mockResolvedValue([])
  kdMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
  kdMocks.getKnowledgeDocRun.mockResolvedValue(makeRun(null))
})

function makeRun(anchorMessageId: string | null) {
  return {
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
    anchorMessageId,
    hasAnchor: true,
    steps: [],
    stats: { messageCount: null },
  }
}

function AssistantHarness({
  initialMessages,
  threadId,
  sendDisabledReason,
  modelProps,
}: {
  initialMessages: UIMessage[]
  threadId: string
  sendDisabledReason?: AssistantProps['sendDisabledReason']
  modelProps?: Pick<
    AssistantProps,
    'modelConfig' | 'modelOptions' | 'onModelConfigChange'
  >
}) {
  const runtime = useChatRuntime({
    id: threadId,
    messages: renderableMessages(initialMessages),
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Assistant
        scope={testScope}
        threadId={threadId}
        contextUsageLimit={128_000}
        modelConfig={null}
        onModelConfigChange={vi.fn()}
        modelOptions={{ models: [], status: 'ready' }}
        {...modelProps}
        initialPage={{ hasMore: false, nextCursor: null }}
        sendDisabledReason={sendDisabledReason}
      />
    </AssistantRuntimeProvider>
  )
}

function renderAssistant(
  initialMessages: UIMessage[] = [],
  threadId: string | null = 'thread-a',
  sendDisabledReason?: AssistantProps['sendDisabledReason'],
) {
  return render(
    <WorkspaceScopeProvider scope={testScope}>
      <KnowledgeDocProvider threadId={threadId} onOpenPanel={vi.fn()}>
        <AssistantHarness
          initialMessages={initialMessages}
          threadId={threadId ?? 'new'}
          sendDisabledReason={sendDisabledReason}
        />
      </KnowledgeDocProvider>
    </WorkspaceScopeProvider>,
  )
}

it('keeps the model panel open as the conversation accepts consecutive choices', async () => {
  const user = userEvent.setup()
  const models: AssistantProps['modelOptions']['models'] = [
    'first',
    'second',
  ].map(id => ({
    id,
    modelId: id,
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    connectionId: 'one',
    baseUrl: 'https://example.com',
    status: 'connected',
    reasoningLevels: ['low', 'high'],
    contextWindow: 400_000,
  }))
  const onModelConfigChange = vi
    .fn<AssistantProps['onModelConfigChange']>()
    .mockResolvedValue({ ok: true })
  const view = (modelConfig: AssistantProps['modelConfig']) => (
    <WorkspaceScopeProvider scope={testScope}>
      <AssistantHarness
        initialMessages={[]}
        threadId="thread-a"
        modelProps={{
          modelConfig,
          modelOptions: { models, status: 'ready' },
          onModelConfigChange,
        }}
      />
    </WorkspaceScopeProvider>
  )
  const { rerenderUi } = await renderWithProbeRouter(
    view({
      modelEntryId: 'first',
      reasoningLevel: 'low',
      contextUsageLimit: 200_000,
    }),
  )
  await user.click(screen.getByRole('button', { name: 'first' }))
  const panel = screen.getByRole('dialog')
  for (const name of [/second/, '高']) {
    await user.click(screen.getByRole('radio', { name }))
    const next = onModelConfigChange.mock.calls.at(-1)![0]
    rerenderUi(
      view({
        ...next,
        reasoningLevel: next.reasoningLevel ?? null,
        contextUsageLimit: null,
      }),
    )
    expect(panel).toBeInTheDocument()
    expect(screen.getByRole('radio', { name })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  }
  expect(onModelConfigChange).toHaveBeenCalledTimes(2)
  expect(onModelConfigChange.mock.calls.at(-1)![0]).not.toHaveProperty(
    'contextUsageLimit',
  )
  await user.click(screen.getByRole('textbox'))
  expect(panel).not.toBeInTheDocument()
})

describe('Assistant context usage', () => {
  const reply = {
    id: 'a',
    role: 'assistant',
    parts: [{ type: 'text', text: 'Reply' }],
  } satisfies UIMessage

  it('uses the server estimate for legacy history', async () => {
    renderAssistant([reply])
    await userEvent.click(screen.getByRole('button', { name: /上下文用量/ }))
    await waitFor(() =>
      expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '25'),
    )
    expect(apiMocks.getContextUsage).toHaveBeenCalledOnce()
  })

  it('restores official usage and switches to the returned estimate after manual compaction', async () => {
    apiMocks.compactContext.mockResolvedValue({
      observed: true,
      reflected: false,
      usage: { messageTokens: 10_000, observationTokens: 2_800 },
    })
    renderAssistant([
      {
        ...reply,
        metadata: {
          steps: [{ usage: { inputTokens: 60_000, outputTokens: 4_000 } }],
        },
      },
    ])
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /上下文用量/ }))
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '50')
    expect(apiMocks.getContextUsage).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '整理上下文' }))
    await waitFor(() =>
      expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '10'),
    )
    expect(apiMocks.getContextUsage).toHaveBeenCalledOnce()
  })
})

describe('Assistant slash command', () => {
  const turn: UIMessage[] = [
    { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Question' }] },
    { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Reply' }] },
  ]

  async function expectExchangeAfterReply() {
    const card = await screen.findByTestId('kd-pill')
    const command = screen.getByText('生成知识文档')
    expect(screen.getByText('Reply')).toAppearBefore(command)
    expect(command).toAppearBefore(card)
    return card
  }

  it('anchors the command to the live reply without allowing the prior user message to be replaced', async () => {
    const user = userEvent.setup()
    kdMocks.getKnowledgeDocRun.mockResolvedValue(makeRun('server-reply'))
    renderAssistant(turn)
    await user.type(screen.getByLabelText('消息输入框'), '/')
    await user.click(
      (await screen.findByText('生成知识文档')).closest('button')!,
    )
    await expectExchangeAfterReply()
    await user.hover(screen.getByText('Question'))
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
  })

  it.each(['running', 'suspended', 'cancelling'])(
    'keeps the disabled command visible while %s',
    async status => {
      const user = userEvent.setup()
      kdMocks.listKnowledgeDocRuns.mockResolvedValue([
        { ...makeRun('a1'), status },
      ])
      renderAssistant(turn)
      const input = screen.getByLabelText('消息输入框')
      await user.type(input, '/')
      const option = await screen.findByRole('option', { name: /生成知识文档/ })
      expect(option).toBeVisible()
      expect(option).toBeDisabled()
      await user.click(option)
      await user.keyboard('{Enter}')
      expect(kdMocks.startKnowledgeDocRun).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: '发送消息' })).toBeDisabled()
    },
  )

  it.each(['success', 'failed', 'cancelled'])(
    'retains a writable chat draft until manual send after %s',
    async status => {
      const user = userEvent.setup()
      kdMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun('a1')])
      kdMocks.cancelKnowledgeDocRun.mockResolvedValue({
        ...makeRun('a1'),
        status,
        stage: null,
      })
      renderAssistant(turn)
      await screen.findByTestId('kd-pill')
      const input = screen.getByLabelText('消息输入框') as HTMLTextAreaElement
      const send = screen.getByRole('button', { name: '发送消息' })
      expect(input).toBeEnabled()
      await user.type(input, '草稿{Enter}')
      await user.paste('第二行')
      expect(input).toHaveValue('草稿\n第二行')
      expect(send).toBeDisabled()
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
      await user.keyboard('{Control>}{Enter}{/Control}')
      const draft = input.value
      fireEvent.submit(input.form!)
      expect(input).toHaveValue(draft)
      expect(input.value).toContain('第二行')
      await user.click(screen.getByRole('button', { name: '放弃生成' }))
      await waitFor(() => expect(send).toBeEnabled())
      expect(input).toHaveValue(draft)
      expect(kdMocks.startKnowledgeDocRun).not.toHaveBeenCalled()
      await user.clear(input)
      await user.type(input, '/')
      expect(
        await screen.findByRole('option', { name: /生成知识文档/ }),
      ).toBeEnabled()
    },
  )

  it.each(['u1', 'a1'])(
    'restores a saved anchor on %s after its reply and before the next turn',
    async anchorMessageId => {
      kdMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun(anchorMessageId)])
      renderAssistant([
        ...turn,
        { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Next' }] },
        {
          id: 'a2',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Another reply' }],
        },
      ])
      const card = await expectExchangeAfterReply()
      expect(card).toAppearBefore(screen.getByText('Next'))
    },
  )

  it.each([
    ['run limit', 'thread-a', RUN_LIMIT_MESSAGE],
    ['missing model selection', null, '请先选择模型'],
    ['no models', null, { placeholder: 'Setup required', disableTools: true }],
  ] as const)(
    'shows %s in the input without an extra alert row',
    (_, thread, reason) => {
      const { unmount } = renderAssistant([], thread)
      const defaultHint = screen
        .getByRole('textbox')
        .getAttribute('placeholder')
      unmount()
      renderAssistant([], thread, reason)

      const input = screen.getByRole('textbox')
      expect(input).toBeDisabled()
      expect(input.getAttribute('placeholder')).toBeTruthy()
      expect(input.getAttribute('placeholder')).not.toBe(defaultHint)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: '发送消息' })).toBeDisabled()
    },
  )

  it('keeps composer tools enabled at the run limit', () => {
    renderAssistant([], 'thread-a', RUN_LIMIT_MESSAGE)
    expect(screen.getByRole('button', { name: '添加附件' })).toBeEnabled()
    expect(screen.getByRole('button', { name: /上下文用量/ })).toBeEnabled()
  })

  it('disables composer tools but keeps model setup accessible when a draft has no models', async () => {
    const user = userEvent.setup()
    renderAssistant([], null, {
      placeholder: 'Setup required',
      disableTools: true,
    })
    expect(screen.getByRole('button', { name: '添加附件' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /上下文用量/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /未配置模型/ }))
    expect(await screen.findByRole('button', { name: /AI 服务/ })).toBeEnabled()
  })

  it('shows a disabled command in a draft without loading knowledge doc runs', async () => {
    const user = userEvent.setup()
    renderAssistant([], null)

    const input = screen.getByLabelText('消息输入框')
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

    const input = screen.getByLabelText('消息输入框')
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

    const input = screen.getByLabelText('消息输入框')
    await user.type(input, '/')

    const item = (await screen.findByText('生成知识文档')).closest('button')
    expect(item).toBeEnabled()
    await user.click(item!)

    expect(kdMocks.startKnowledgeDocRun).toHaveBeenCalledWith('thread-a')
    expect(input).toHaveValue('')
  })

  it('does not show the command popover for plain text', async () => {
    const user = userEvent.setup()
    renderAssistant()

    const input = screen.getByLabelText('消息输入框')
    await user.type(input, '你好')

    expect(screen.queryByText('生成知识文档')).not.toBeInTheDocument()
    expect(input).toHaveValue('你好')
  })
})
