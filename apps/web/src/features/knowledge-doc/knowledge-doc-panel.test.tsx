import { withWorkspaceScope } from '@/test/workspace-scope'
import { testScope } from '@/test/scope'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import type { KnowledgeDocRun } from '@/lib/http/rpc-types'
import { KnowledgeDocProvider } from './knowledge-doc-context'
import { KnowledgeDocExchangeSlot } from './knowledge-doc-exchange'
import { KnowledgeDocPanel } from './knowledge-doc-panel'

const editorLoaded = vi.hoisted(() => vi.fn())
const apiMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  cancelKnowledgeDocRun: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
}))

vi.mock('@/features/knowledge-doc/api', () => ({ runApi: () => apiMocks }))

vi.mock('@/components/markdown/markdown-editor', async () => {
  editorLoaded()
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
    stats: { messageCount: 1 },
    ...overrides,
  }
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

async function renderPanel(threadId = THREAD_A) {
  return renderWithProbeRouter(
    <TestWorkspace>
      <KnowledgeDocProvider threadId={threadId} onOpenPanel={vi.fn()}>
        <KnowledgeDocPanel />
      </KnowledgeDocProvider>
    </TestWorkspace>,
  )
}

beforeEach(() => {
  TestWorkspace = withWorkspaceScope({
    ...testScope,
    signal: new AbortController().signal,
  })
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
  it('does not offer panel actions before a run exists', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
    await renderPanel()
    await flush()

    await vi.dynamicImportSettled()
    expect(editorLoaded).not.toHaveBeenCalled()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('loads the outline into the editor for review without confirm actions', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    await renderPanel()
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 生成大纲')
    const panel = screen.getByRole('complementary')
    expect(panel.querySelector('footer')).toBeNull()
    expect(screen.getByTestId('md-editor').nextElementSibling).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('hides the editor scrollbar 500 ms after the last scroll', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    await renderPanel()
    await flush()

    const viewport = screen.getByTestId('md-editor').closest('[data-scrolling]')
    expect(viewport).toHaveAttribute('data-scrolling', 'false')
    fireEvent.scroll(viewport!)
    expect(viewport).toHaveAttribute('data-scrolling', 'true')
    act(() => vi.advanceTimersByTime(300))
    fireEvent.scroll(viewport!)
    act(() => vi.advanceTimersByTime(499))
    expect(viewport).toHaveAttribute('data-scrolling', 'true')
    act(() => vi.advanceTimersByTime(1))
    expect(viewport).toHaveAttribute('data-scrolling', 'false')
  })

  it('prefers the persisted draft over the generated outline', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ draft: '# 草稿大纲' }),
    ])
    await renderPanel()
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 草稿大纲')
  })

  it('debounces draft saves while editing', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    await renderPanel()
    await flush()

    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '# 编辑中' },
    })
    await act(() => vi.advanceTimersByTimeAsync(700))
    expect(apiMocks.saveKnowledgeDocDraft).not.toHaveBeenCalled()

    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
      'run-1',
      '# 编辑中',
    )
  })

  it('saves edits from the document stage as drafts', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({
        stage: 'document',
        outline: '# 生成大纲',
        document: '# 生成正文',
      }),
    ])
    await renderPanel()
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 生成正文')
    expect(screen.queryByRole('button')).toBeNull()
    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '# 最终正文' },
    })
    await act(() => vi.advanceTimersByTimeAsync(800))

    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
      'run-1',
      '# 最终正文',
    )
  })

  it('links to the saved document in the knowledge base', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({
        status: 'success',
        stage: 'saved',
        result: { documentId: 'doc-1' },
      }),
    ])
    await renderPanel()
    await flush()

    expect(
      screen.getByRole('link', { name: '在知识库中打开' }),
    ).toHaveAttribute('href', '/knowledge/doc-1')
    expect(
      screen.queryByRole('button', { name: '打开所在文件夹' }),
    ).not.toBeInTheDocument()
  })

  it('encodes the document id in the knowledge base link', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({
        status: 'success',
        stage: 'saved',
        result: { documentId: 'doc/with spaces?#😀' },
      }),
    ])
    await renderPanel()
    await flush()

    expect(
      screen.getByRole('link', { name: '在知识库中打开' }),
    ).toHaveAttribute(
      'href',
      '/knowledge/doc%2Fwith%20spaces%3F%23%F0%9F%98%80',
    )
  })

  it('omits the knowledge base link when the run has no document result', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'success', stage: 'saved', result: null }),
    ])
    await renderPanel()
    await flush()

    expect(screen.getByText('文档已保存')).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: '在知识库中打开' }),
    ).not.toBeInTheDocument()
  })

  it('does not offer retry actions after failure', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'failed', stage: null, error: '会话暂无可生成的内容' }),
    ])
    await renderPanel()
    await flush()

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('keeps workflow actions out of the panel during running and stalled generation', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'running', outline: null }),
    ])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', outline: null }),
    )
    await renderPanel()
    await flush()

    expect(screen.queryByRole('button', { name: '放弃生成' })).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(121_500))

    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
    expect(screen.queryByRole('button', { name: '放弃生成' })).toBeNull()
  })

  it('offers discard only on the card and keeps panel edits on Escape', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ draft: '已保存编辑' }),
    ])
    await renderWithProbeRouter(
      <TestWorkspace>
        <KnowledgeDocProvider threadId={THREAD_A} onOpenPanel={vi.fn()}>
          <KnowledgeDocExchangeSlot messageId="m1" />
          <KnowledgeDocPanel />
        </KnowledgeDocProvider>
      </TestWorkspace>,
    )
    await flush()
    const panel = within(screen.getByRole('complementary'))
    expect(panel.queryByRole('button', { name: '放弃生成' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '放弃生成' }))
    await flush()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await flush()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(apiMocks.cancelKnowledgeDocRun).not.toHaveBeenCalled()
    expect(screen.getByTestId('md-editor')).toHaveValue('已保存编辑')
  })

  it('restores the shared edited content when remounted', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    const view = render(
      <TestWorkspace>
        <KnowledgeDocProvider threadId={THREAD_A} onOpenPanel={vi.fn()}>
          <KnowledgeDocPanel />
        </KnowledgeDocProvider>
      </TestWorkspace>,
    )
    await flush()

    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '# 编辑中' },
    })

    view.rerender(
      <TestWorkspace>
        <KnowledgeDocProvider threadId={THREAD_A} onOpenPanel={vi.fn()}>
          <KnowledgeDocPanel key="remount" />
        </KnowledgeDocProvider>
      </TestWorkspace>,
    )
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 编辑中')
  })

  it('offers only collapse in the header and leaves the workflow untouched', async () => {
    const close = vi.fn()
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    const view = (key: string) => (
      <TestWorkspace>
        <KnowledgeDocProvider threadId={THREAD_A} onOpenPanel={vi.fn()}>
          <KnowledgeDocPanel key={key} onClose={close} />
        </KnowledgeDocProvider>
      </TestWorkspace>
    )
    const { rerender } = render(view('a'))
    await flush()
    fireEvent.change(screen.getByTestId('md-editor'), {
      target: { value: '刚输入的草稿' },
    })
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '收起面板' }))
    expect(close).toHaveBeenCalledOnce()
    expect(apiMocks.cancelKnowledgeDocRun).not.toHaveBeenCalled()
    expect(apiMocks.resumeKnowledgeDocRun).not.toHaveBeenCalled()
    rerender(view('b'))
    await flush()
    expect(screen.getByTestId('md-editor')).toHaveValue('刚输入的草稿')
  })

  it('reloads for a new thread', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    const { rerender } = await renderPanel()
    await flush()
    expect(screen.getByTestId('md-editor')).toHaveValue('# 生成大纲')

    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ runId: 'run-2', threadId: 'thread-b', outline: '# 另一篇' }),
    ])
    rerender(
      <TestWorkspace>
        <KnowledgeDocProvider threadId="thread-b" onOpenPanel={vi.fn()}>
          <KnowledgeDocPanel />
        </KnowledgeDocProvider>
      </TestWorkspace>,
    )
    await flush()

    expect(screen.getByTestId('md-editor')).toHaveValue('# 另一篇')
  })
})

let TestWorkspace: ReturnType<typeof withWorkspaceScope>
