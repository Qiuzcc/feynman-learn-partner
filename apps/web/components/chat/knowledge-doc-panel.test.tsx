import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocRun } from '@/lib/knowledge-doc-api'
import { KnowledgeDocProvider } from './knowledge-doc-context'
import { KnowledgeDocPanel } from './knowledge-doc-panel'

const apiMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
}))

vi.mock('@/lib/knowledge-doc-api', () => apiMocks)

vi.mock('@/components/knowledge-doc/markdown-editor', async () => {
  const { useState } = await import('react')
  return {
    MarkdownEditor: ({
      defaultValue,
      onChange,
    }: {
      defaultValue: string
      onChange: (value: string) => void
    }) => {
      const [value, setValue] = useState(defaultValue)
      return (
        <textarea
          data-testid="md-editor"
          value={value}
          onChange={event => {
            setValue(event.target.value)
            onChange(event.target.value)
          }}
        />
      )
    },
  }
})

const RESOURCE_ID = 'resource-a'
const THREAD_A = 'thread-a'

function makeRun(overrides: Partial<KnowledgeDocRun> = {}): KnowledgeDocRun {
  return {
    runId: 'run-1',
    threadId: THREAD_A,
    status: 'suspended',
    stage: 'outline',
    outline: '# 生成大纲',
    document: null,
    title: null,
    draft: null,
    result: null,
    error: null,
    anchorMessageId: 'm1',
    hasAnchor: true,
    steps: [],
    stats: { messageCount: 1, sourceCount: 0 },
    ...overrides,
  }
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

function renderPanel(threadId = THREAD_A) {
  const onClose = vi.fn()
  const view = render(
    <KnowledgeDocProvider
      resourceId={RESOURCE_ID}
      threadId={threadId}
      onOpenPanel={vi.fn()}
    >
      <KnowledgeDocPanel onClose={onClose} />
    </KnowledgeDocProvider>,
  )
  return { ...view, onClose }
}

beforeEach(() => {
  vi.useFakeTimers()
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-new' })
  apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
  apiMocks.saveKnowledgeDocDraft.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('KnowledgeDocPanel', () => {
  it('shows an empty state that starts a run', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', outline: null }),
    )
    renderPanel()
    await flush()

    fireEvent.click(screen.getByRole('button', { name: '开始生成' }))
    await flush()
    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledWith(
      RESOURCE_ID,
      THREAD_A,
    )
  })

  it('shows the stage from the six-step timeline', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({
        status: 'suspended',
        stage: 'document',
        document: '# 正文',
        steps: [
          { id: 'extract-history', status: 'done' },
          { id: 'generate-outline', status: 'done' },
          { id: 'review-outline', status: 'done' },
          { id: 'generate-document', status: 'done' },
          { id: 'review-document', status: 'waiting_user' },
          { id: 'save-document', status: 'pending' },
        ],
      }),
    ])
    renderPanel()
    await flush()

    expect(screen.getByText('等待确认正文')).toBeInTheDocument()
  })

  it('shows outline generation progress without an editor', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'running', stage: 'outline', outline: null }),
    ])
    renderPanel()
    await flush()

    expect(screen.getByText('正在生成大纲…')).toBeInTheDocument()
    expect(screen.queryByTestId('md-editor')).not.toBeInTheDocument()
  })

  it('shows document generation progress', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'running', stage: 'document' }),
    ])
    renderPanel()
    await flush()

    expect(screen.getByText('正在生成文档…')).toBeInTheDocument()
  })

  it('loads the outline into the editor for review', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    renderPanel()
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 生成大纲')
    expect(
      screen.getByRole('button', { name: '确认大纲并生成文档' }),
    ).toBeInTheDocument()
  })

  it('prefers the persisted draft over the generated outline', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ draft: '# 草稿大纲' }),
    ])
    renderPanel()
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 草稿大纲')
  })

  it('debounces draft saves while editing', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    renderPanel()
    await flush()

    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '# 编辑中' },
    })
    await act(() => vi.advanceTimersByTimeAsync(700))
    expect(apiMocks.saveKnowledgeDocDraft).not.toHaveBeenCalled()

    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
      RESOURCE_ID,
      'run-1',
      '# 编辑中',
    )
  })

  it('confirms the outline with the edited content', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', stage: 'document' }),
    )
    renderPanel()
    await flush()

    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '# 新大纲' },
    })
    fireEvent.click(screen.getByRole('button', { name: '确认大纲并生成文档' }))
    await flush()

    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith(
      RESOURCE_ID,
      'run-1',
      { outline: '# 新大纲' },
    )
  })

  it('flushes the draft before resuming on confirm', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', stage: 'document' }),
    )
    renderPanel()
    await flush()

    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '# 新大纲' },
    })
    fireEvent.click(screen.getByRole('button', { name: '确认大纲并生成文档' }))
    await flush()

    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
      RESOURCE_ID,
      'run-1',
      '# 新大纲',
    )
    expect(
      apiMocks.saveKnowledgeDocDraft.mock.invocationCallOrder[0],
    ).toBeLessThan(apiMocks.resumeKnowledgeDocRun.mock.invocationCallOrder[0])
  })

  it('saves the edited document from the document stage', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({
        stage: 'document',
        outline: '# 生成大纲',
        document: '# 生成正文',
      }),
    ])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', stage: 'document' }),
    )
    renderPanel()
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 生成正文')
    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '# 最终正文' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存为 Markdown' }))
    await flush()

    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith(
      RESOURCE_ID,
      'run-1',
      { document: '# 最终正文' },
    )
  })

  it('shows the saved path and offers regeneration', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({
        status: 'success',
        stage: 'saved',
        result: {
          filePath: '/data/knowledge-docs/标题.md',
          fileName: '标题.md',
        },
      }),
    ])
    renderPanel()
    await flush()

    expect(screen.getByText('/data/knowledge-docs/标题.md')).toBeInTheDocument()
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ runId: 'run-new', status: 'running', outline: null }),
    )
    fireEvent.click(screen.getByRole('button', { name: '重新生成' }))
    await flush()
    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalled()
  })

  it('shows failure details and retries with a new run', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'failed', stage: null, error: '会话暂无可生成的内容' }),
    ])
    renderPanel()
    await flush()

    expect(screen.getByText('会话暂无可生成的内容')).toBeInTheDocument()
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ runId: 'run-new', status: 'running', outline: null }),
    )
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await flush()
    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalled()
  })

  it('offers retry when generation appears stalled', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'running', outline: null }),
    ])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', outline: null }),
    )
    renderPanel()
    await flush()

    await act(() => vi.advanceTimersByTimeAsync(121_500))
    expect(screen.getByText('生成似乎已中断')).toBeInTheDocument()
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ runId: 'run-new', status: 'running', outline: null }),
    )
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await flush()
    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalled()
  })

  it('restores the shared edited content when remounted', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    const onClose = vi.fn()
    const view = render(
      <KnowledgeDocProvider
        resourceId={RESOURCE_ID}
        threadId={THREAD_A}
        onOpenPanel={vi.fn()}
      >
        <KnowledgeDocPanel onClose={onClose} />
      </KnowledgeDocProvider>,
    )
    await flush()

    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '# 编辑中' },
    })

    view.rerender(
      <KnowledgeDocProvider
        resourceId={RESOURCE_ID}
        threadId={THREAD_A}
        onOpenPanel={vi.fn()}
      >
        <KnowledgeDocPanel key="remount" onClose={onClose} />
      </KnowledgeDocProvider>,
    )
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 编辑中')
  })

  it('closes via the header button', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
    const { onClose } = renderPanel()
    await flush()

    fireEvent.click(screen.getByRole('button', { name: '关闭知识文档面板' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('reloads for a new thread', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    const { rerender } = renderPanel()
    await flush()
    expect(screen.getByTestId('md-editor')).toHaveValue('# 生成大纲')

    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ runId: 'run-2', threadId: 'thread-b', outline: '# 另一篇' }),
    ])
    rerender(
      <KnowledgeDocProvider
        resourceId={RESOURCE_ID}
        threadId="thread-b"
        onOpenPanel={vi.fn()}
      >
        <KnowledgeDocPanel onClose={vi.fn()} />
      </KnowledgeDocProvider>,
    )
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 另一篇')
  })
})
