import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import type {
  KnowledgeDocRun,
  KnowledgeDocStep,
  KnowledgeDocStepStatus,
} from '@feynman-learn-partner/contracts'
import { KnowledgeDocContext } from './knowledge-doc-context'
import {
  KnowledgeDocExchange,
  KnowledgeDocExchangeSlot,
  selectAnchoredRuns,
} from './knowledge-doc-exchange'

const STEP_IDS: KnowledgeDocStep['id'][] = [
  'extract-history',
  'generate-outline',
  'review-outline',
  'generate-document',
  'review-document',
  'save-document',
]

function steps(
  overrides: Partial<
    Record<KnowledgeDocStep['id'], KnowledgeDocStepStatus>
  > = {},
): KnowledgeDocStep[] {
  return STEP_IDS.map(id => ({ id, status: overrides[id] ?? 'pending' }))
}

function makeRun(overrides: Partial<KnowledgeDocRun> = {}): KnowledgeDocRun {
  return {
    runId: 'run-1',
    threadId: 'thread-a',
    status: 'suspended',
    stage: 'outline',
    outline: '# 标题\n## 背景与现状\n## 方案对比',
    document: null,
    title: null,
    draft: null,
    result: null,
    error: null,
    anchorMessageId: 'm1',
    hasAnchor: true,
    steps: steps(),
    stats: { messageCount: 18 },
    ...overrides,
  }
}

async function renderCard(
  run: KnowledgeDocRun,
  options: {
    latest?: boolean
    editorDraft?: { key: string; content: string } | null
  } = {},
) {
  const onCancel = vi.fn()
  const onConfirm = vi.fn().mockResolvedValue(undefined)
  const onRetry = vi.fn().mockResolvedValue(undefined)
  const onOpenPanel = vi.fn()

  await renderWithProbeRouter(
    <KnowledgeDocExchange
      run={run}
      latest={options.latest ?? true}
      editorDraft={options.editorDraft ?? null}
      onCancel={onCancel}
      cancelling={false}
      onConfirm={onConfirm}
      onRetry={onRetry}
      onOpenPanel={onOpenPanel}
    />,
  )

  return { onConfirm, onRetry, onOpenPanel, onCancel }
}

describe('KnowledgeDocExchange', () => {
  const generationModels = {
    outline: { name: 'Planner', reasoningLevel: 'high' },
    document: { name: 'Writer', reasoningLevel: 'max' },
  } as const

  it.each([
    ['generate-outline', 'Planner', '高'],
    ['generate-document', 'Writer', '最高'],
  ] as const)(
    'shows the bound model and reasoning for %s',
    async (id, name, level) => {
      await renderCard(
        makeRun({
          status: 'running',
          generationModels,
          steps: steps({ [id]: 'running' }),
        }),
      )
      expect(
        screen.getAllByRole('definition').map(node => node.textContent),
      ).toEqual([name, level])
    },
  )

  it.each([
    [{ reasoningLevel: 'none' }, '关闭'],
    [{ reasoningLevel: null }, '不支持调节'],
    [{}, '未指定'],
  ] as const)(
    'distinguishes reasoning states for %j',
    async (setting, label) => {
      await renderCard(
        makeRun({
          status: 'running',
          generationModels: { document: { name: 'Writer', ...setting } },
          steps: steps({ 'generate-document': 'running' }),
        }),
      )
      expect(screen.getAllByRole('definition')[1]).toHaveTextContent(label)
    },
  )

  it.each(['extract-history', 'review-outline', 'save-document'] as const)(
    'hides the bound models during %s',
    async id => {
      const reviewing = id === 'review-outline'
      await renderCard(
        makeRun({
          status: reviewing ? 'suspended' : 'running',
          generationModels,
          steps: steps({ [id]: reviewing ? 'waiting_user' : 'running' }),
        }),
      )
      expect(screen.queryByText(/Planner|Writer/)).not.toBeInTheDocument()
    },
  )

  it('renders step statuses during outline generation', async () => {
    await renderCard(
      makeRun({
        status: 'running',
        stage: 'outline',
        outline: null,
        steps: steps({
          'extract-history': 'done',
          'generate-outline': 'running',
        }),
      }),
    )

    const rendered = screen.getAllByTestId('kd-step')
    expect(rendered.map(step => step.dataset.status)).toEqual([
      'done',
      'running',
      'pending',
      'pending',
      'pending',
      'pending',
    ])
  })

  it('opens and confirms the outline without previewing it in the card', async () => {
    const { onOpenPanel, onConfirm } = await renderCard(
      makeRun({
        steps: steps({
          'extract-history': 'done',
          'generate-outline': 'done',
          'review-outline': 'waiting_user',
        }),
      }),
      {
        editorDraft: {
          key: 'run-1:outline',
          content: '# 标题\n- 编辑中的章节\n  - 要点',
        },
      },
    )

    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.queryByText(/编辑中的章节/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '打开大纲' }))
    expect(onOpenPanel).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '确认并继续' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('confirms the edited document content', async () => {
    const { onConfirm } = await renderCard(
      makeRun({
        stage: 'document',
        document: '# 生成正文',
        steps: steps({
          'extract-history': 'done',
          'generate-outline': 'done',
          'review-outline': 'done',
          'generate-document': 'done',
          'review-document': 'waiting_user',
        }),
      }),
    )

    fireEvent.click(screen.getByRole('button', { name: '保存到知识库' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('treats a delivered card as read-only', async () => {
    const { onOpenPanel } = await renderCard(
      makeRun({
        status: 'success',
        stage: 'saved',
        title: '标题',
        result: { documentId: 'doc-1' },
        steps: steps({
          'extract-history': 'done',
          'generate-outline': 'done',
          'review-outline': 'done',
          'generate-document': 'done',
          'review-document': 'done',
          'save-document': 'done',
        }),
      }),
    )

    expect(
      screen.getByRole('link', { name: '在知识库中打开' }),
    ).toHaveAttribute('href', '/knowledge/doc-1')
    expect(
      screen.queryByRole('button', { name: '确认并继续' }),
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '打开面板' }))
    expect(onOpenPanel).toHaveBeenCalled()
  })

  it('encodes the document id in the knowledge base link', async () => {
    await renderCard(
      makeRun({
        status: 'success',
        stage: 'saved',
        result: { documentId: 'doc/with spaces?#😀' },
      }),
    )

    expect(
      screen.getByRole('link', { name: '在知识库中打开' }),
    ).toHaveAttribute(
      'href',
      '/knowledge/doc%2Fwith%20spaces%3F%23%F0%9F%98%80',
    )
  })

  it('offers a retry after failure', async () => {
    const { onRetry } = await renderCard(
      makeRun({
        status: 'failed',
        stage: null,
        error: '模型响应超时',
        steps: steps({
          'extract-history': 'done',
          'generate-outline': 'failed',
        }),
      }),
    )

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('omits the knowledge base link when the run has no document result', async () => {
    await renderCard(
      makeRun({
        status: 'success',
        stage: 'saved',
        title: '标题',
        result: null,
      }),
    )

    expect(
      screen.queryByRole('link', { name: '在知识库中打开' }),
    ).not.toBeInTheDocument()
  })

  it('opens the document in the panel without showing its contents in the card', async () => {
    const excerpt = '这是一段正文。'.repeat(16)
    const { onOpenPanel } = await renderCard(
      makeRun({
        stage: 'document',
        document: `# 标题\n${excerpt}`,
        steps: [],
      }),
    )

    expect(screen.queryByText(excerpt)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '打开正文' }))
    expect(onOpenPanel).toHaveBeenCalledOnce()
  })
})

function makeContext(runs: KnowledgeDocRun[]) {
  return {
    threadId: 'thread-a',
    runs,
    run: runs[0] ?? null,
    loading: false,
    error: null,
    stale: false,
    blocksSend: true,
    requestCancel: vi.fn(),
    cancelling: false,
    editorDraft: null,
    setEditorContent: vi.fn(),
    start: vi.fn().mockResolvedValue(undefined),
    reload: vi.fn().mockResolvedValue(undefined),
    confirm: vi.fn().mockResolvedValue(undefined),
    saveDraft: vi.fn().mockResolvedValue(undefined),
    startOrOpen: vi.fn().mockResolvedValue(undefined),
    openPanel: vi.fn(),
    clientAnchorMessageId: null,
    clientAnchorRunId: null,
  }
}

describe('selectAnchoredRuns', () => {
  it('binds the client fallback to the run created by this command', () => {
    const older = makeRun({ runId: 'r1', anchorMessageId: 'old-server-id' })
    const created = makeRun({ runId: 'r2', anchorMessageId: 'new-server-id' })

    expect(
      selectAnchoredRuns(
        [created, older],
        'command-message',
        'command-message',
        'r2',
      ).map(run => run.runId),
    ).toEqual(['r2'])
    expect(
      selectAnchoredRuns(
        [created, older],
        'command-message',
        'command-message',
        'r1',
      ).map(run => run.runId),
    ).toEqual(['r1'])
    expect(
      selectAnchoredRuns(
        [older, created],
        'command-message',
        'command-message',
        'r2',
      ).map(run => run.runId),
    ).toEqual(['r2'])
  })

  it('selects runs by anchor in chronological order', async () => {
    const runs = [
      makeRun({ runId: 'r2', anchorMessageId: 'm1' }),
      makeRun({ runId: 'r1', anchorMessageId: 'm1' }),
    ]

    expect(selectAnchoredRuns(runs, 'm1').map(run => run.runId)).toEqual([
      'r1',
      'r2',
    ])
    expect(selectAnchoredRuns(runs, 'm2')).toEqual([])
  })
})

describe('KnowledgeDocExchangeSlot', () => {
  it('renders the latest active run at the live client message id before history refresh', async () => {
    const runs = [makeRun({ anchorMessageId: 'server-message-id' })]
    const context = {
      ...makeContext(runs),
      clientAnchorMessageId: 'client-message-id',
      clientAnchorRunId: 'run-1',
    }

    const { rerender } = render(
      <KnowledgeDocContext.Provider value={context}>
        <KnowledgeDocExchangeSlot messageId="client-message-id" />
      </KnowledgeDocContext.Provider>,
    )
    expect(
      screen.getByRole('button', { name: '确认并继续' }),
    ).toBeInTheDocument()

    rerender(
      <KnowledgeDocContext.Provider value={context}>
        <KnowledgeDocExchangeSlot messageId="another-message-id" />
      </KnowledgeDocContext.Provider>,
    )
    expect(
      screen.queryByRole('button', { name: '确认并继续' }),
    ).not.toBeInTheDocument()
  })

  it('renders only the runs anchored to the message', async () => {
    const runs = [makeRun({ anchorMessageId: 'm1' })]

    const { container, rerender } = render(
      <KnowledgeDocContext.Provider value={makeContext(runs)}>
        <KnowledgeDocExchangeSlot messageId="m1" />
      </KnowledgeDocContext.Provider>,
    )

    expect(container).not.toBeEmptyDOMElement()

    rerender(
      <KnowledgeDocContext.Provider value={makeContext(runs)}>
        <KnowledgeDocExchangeSlot messageId="m9" />
      </KnowledgeDocContext.Provider>,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('hides legacy runs without anchor information', async () => {
    const runs = [makeRun({ hasAnchor: false, anchorMessageId: null })]

    const { container } = render(
      <KnowledgeDocContext.Provider value={makeContext(runs)}>
        <KnowledgeDocExchangeSlot messageId={null} />
      </KnowledgeDocContext.Provider>,
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('renders two cards for the same anchor with the older one read-only', async () => {
    const runs = [
      makeRun({
        runId: 'r2',
        status: 'running',
        stage: 'outline',
        outline: null,
        anchorMessageId: 'm1',
      }),
      makeRun({
        runId: 'r1',
        status: 'success',
        stage: 'saved',
        anchorMessageId: 'm1',
        result: { documentId: 'doc-1' },
      }),
    ]

    await renderWithProbeRouter(
      <KnowledgeDocContext.Provider value={makeContext(runs)}>
        <KnowledgeDocExchangeSlot messageId="m1" />
      </KnowledgeDocContext.Provider>,
    )

    const cards = document.querySelectorAll(
      '[data-slot="knowledge-doc-exchange"]',
    )
    expect(cards).toHaveLength(2)
    expect(screen.getAllByTestId('kd-pill')).toHaveLength(2)
    expect(
      screen.queryByRole('button', { name: '确认并继续' }),
    ).not.toBeInTheDocument()
  })
})

it('passes the live message anchor when retrying a failed run', () => {
  const context = {
    ...makeContext([
      makeRun({ status: 'failed', stage: null, error: 'timeout' }),
    ]),
    clientAnchorMessageId: 'live',
    clientAnchorRunId: 'run-1',
  }
  render(
    <KnowledgeDocContext.Provider value={context}>
      <KnowledgeDocExchangeSlot messageId="live" />
    </KnowledgeDocContext.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(context.start).toHaveBeenCalledWith('live')
})

it('cancels from an active card', async () => {
  const { onCancel } = await renderCard(makeRun())
  fireEvent.click(screen.getByRole('button', { name: '放弃生成' }))
  expect(onCancel).toHaveBeenCalledOnce()
})

it('keeps a cancelled command at the anchor without actions or steps', () => {
  const runs = [makeRun({ status: 'cancelled', stage: null })]
  const { container } = render(
    <KnowledgeDocContext.Provider value={makeContext(runs)}>
      <KnowledgeDocExchangeSlot messageId="m1" />
    </KnowledgeDocContext.Provider>,
  )
  expect(container).not.toBeEmptyDOMElement()
  expect(screen.queryByTestId('kd-step')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})
