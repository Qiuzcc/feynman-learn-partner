import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import type {
  KnowledgeDocRun,
  KnowledgeDocStep,
  KnowledgeDocStepStatus,
} from '@/features/knowledge-doc/api'
import { KnowledgeDocContext } from './knowledge-doc-context'
import {
  KnowledgeDocCommandBubble,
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
    stats: { messageCount: 18, sourceCount: 5 },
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
  const onConfirm = vi.fn().mockResolvedValue(undefined)
  const onRetry = vi.fn().mockResolvedValue(undefined)
  const onOpenPanel = vi.fn()

  await renderWithProbeRouter(
    <KnowledgeDocExchange
      run={run}
      latest={options.latest ?? true}
      editorDraft={options.editorDraft ?? null}
      onConfirm={onConfirm}
      onRetry={onRetry}
      onOpenPanel={onOpenPanel}
    />,
  )

  return { onConfirm, onRetry, onOpenPanel }
}

describe('KnowledgeDocExchange', () => {
  it('describes outline generation with message and source counts', async () => {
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

    expect(
      screen.getByText('正在基于 18 条消息、5 个引用来源生成大纲…'),
    ).toBeInTheDocument()
    expect(screen.getByTestId('kd-pill')).toHaveTextContent('进行中')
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

  it('omits the message count clause when stats are unknown', async () => {
    await renderCard(
      makeRun({
        status: 'running',
        stage: 'outline',
        outline: null,
        stats: { messageCount: null, sourceCount: 5 },
        steps: steps({
          'extract-history': 'done',
          'generate-outline': 'running',
        }),
      }),
    )

    expect(
      screen.getByText('正在基于 5 个引用来源生成大纲…'),
    ).toBeInTheDocument()
  })

  it('shows the outline preview and confirms the edited content', async () => {
    const { onConfirm } = await renderCard(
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
          content: '# 标题\n## 编辑中的章节',
        },
      },
    )

    expect(screen.getByTestId('kd-pill')).toHaveTextContent('等待你确认')
    expect(
      screen.getByText('大纲已生成，共 1 个章节。确认后继续生成正文。'),
    ).toBeInTheDocument()
    expect(screen.getByText('编辑中的章节')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '确认并继续' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('previews the persisted draft when nothing was edited', async () => {
    await renderCard(
      makeRun({
        draft: '# 标题\n## 草稿章节',
        steps: steps({
          'extract-history': 'done',
          'generate-outline': 'done',
          'review-outline': 'waiting_user',
        }),
      }),
    )

    expect(screen.getByText('草稿章节')).toBeInTheDocument()
    expect(
      screen.getByText('大纲已生成，共 1 个章节。确认后继续生成正文。'),
    ).toBeInTheDocument()
  })

  it('saves the edited document from the document review', async () => {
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

    expect(
      screen.getByText('正文已生成，共 4 字。确认后保存到知识库。'),
    ).toBeInTheDocument()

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

    expect(screen.getByTestId('kd-pill')).toHaveTextContent('已保存')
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

    expect(screen.getByText('模型响应超时')).toBeInTheDocument()
    expect(screen.getByTestId('kd-pill')).toHaveTextContent('失败')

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
    expect(
      screen.queryByText(/复制路径|打开所在文件夹/),
    ).not.toBeInTheDocument()
  })

  it('expands and collapses a long outline preview', async () => {
    await renderCard(
      makeRun({
        outline: '# 标题\n## 一\n## 二\n## 三\n## 四\n## 五',
        steps: steps({
          'extract-history': 'done',
          'generate-outline': 'done',
          'review-outline': 'waiting_user',
        }),
      }),
    )

    fireEvent.click(screen.getByRole('button', { name: '展开预览' }))
    expect(screen.getByRole('button', { name: '收起预览' })).toBeInTheDocument()
  })

  it('renders the slash command bubble', async () => {
    render(<KnowledgeDocCommandBubble />)
    expect(screen.getByText('生成知识文档')).toBeInTheDocument()
    expect(screen.getByText('命令')).toBeInTheDocument()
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
    editorDraft: null,
    setEditorContent: vi.fn(),
    start: vi.fn().mockResolvedValue(undefined),
    reload: vi.fn().mockResolvedValue(undefined),
    confirm: vi.fn().mockResolvedValue(undefined),
    saveDraft: vi.fn().mockResolvedValue(undefined),
    startOrOpen: vi.fn().mockResolvedValue(undefined),
    openPanel: vi.fn(),
  }
}

describe('selectAnchoredRuns', () => {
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
  it('renders only the runs anchored to the message', async () => {
    const runs = [makeRun({ anchorMessageId: 'm1' })]

    const { container, rerender } = render(
      <KnowledgeDocContext.Provider value={makeContext(runs)}>
        <KnowledgeDocExchangeSlot messageId="m1" />
      </KnowledgeDocContext.Provider>,
    )

    expect(screen.getByText('生成知识文档')).toBeInTheDocument()
    expect(screen.getByText('知识文档')).toBeInTheDocument()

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

    const cards = screen.getAllByText('知识文档')
    expect(cards).toHaveLength(2)
    expect(
      cards[0].closest('[data-slot="knowledge-doc-exchange"]'),
    ).not.toBeNull()
    expect(
      screen.getAllByTestId('kd-pill').map(pill => pill.textContent),
    ).toEqual(['已保存', '进行中'])
    expect(
      screen.queryByRole('button', { name: '确认并继续' }),
    ).not.toBeInTheDocument()
  })
})
