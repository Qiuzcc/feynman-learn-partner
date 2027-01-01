import { withWorkspaceScope } from '@/test/workspace-scope'
import { ConversationApiError } from '@/lib/http/request'
import { testScope } from '@/test/scope'
import { useLayoutEffect } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocRun } from '@/lib/http/rpc-types'
import {
  KnowledgeDocProvider,
  useKnowledgeDocContext,
  type KnowledgeDocContextValue,
} from './knowledge-doc-context'

const apiMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  cancelKnowledgeDocRun: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
}))

vi.mock('@/features/knowledge-doc/api', () => ({ runApi: () => apiMocks }))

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
    steps: [
      { id: 'extract-history', status: 'done' },
      { id: 'generate-outline', status: 'done' },
      { id: 'review-outline', status: 'waiting_user' },
      { id: 'generate-document', status: 'pending' },
      { id: 'review-document', status: 'pending' },
      { id: 'save-document', status: 'pending' },
    ],
    stats: { messageCount: 1 },
    ...overrides,
  }
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

function renderProvider(onOpenPanel = vi.fn()) {
  const value: { current: KnowledgeDocContextValue | null } = { current: null }

  const Probe = () => {
    value.current = useKnowledgeDocContext()
    return <span>probe</span>
  }

  render(
    <TestWorkspace>
      <KnowledgeDocProvider threadId={THREAD_A} onOpenPanel={onOpenPanel}>
        <Probe />
      </KnowledgeDocProvider>
    </TestWorkspace>,
  )

  return {
    onOpenPanel,
    get value(): KnowledgeDocContextValue {
      if (!value.current) throw new Error('context not ready')
      return value.current
    },
  }
}

beforeEach(() => {
  TestWorkspace = withWorkspaceScope({
    ...testScope,
    signal: new AbortController().signal,
  })
  vi.useFakeTimers()
  for (const mock of Object.values(apiMocks)) mock.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('KnowledgeDocProvider', () => {
  it('never exposes the previous live anchor when switching threads or returning', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
    apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())
    const commits = vi.fn()
    function Probe() {
      const { threadId, clientAnchorMessageId, clientAnchorRunId, start } =
        useKnowledgeDocContext()
      useLayoutEffect(() => {
        commits(threadId, clientAnchorMessageId, clientAnchorRunId)
      }, [threadId, clientAnchorMessageId, clientAnchorRunId])
      return <button onClick={() => void start('live')}>Start</button>
    }
    const tree = (threadId: string) => (
      <KnowledgeDocProvider threadId={threadId} onOpenPanel={vi.fn()}>
        <Probe />
      </KnowledgeDocProvider>
    )
    const view = render(tree(THREAD_A), { wrapper: TestWorkspace })
    await flush()
    await act(async () => screen.getByRole('button').click())
    expect(commits).toHaveBeenLastCalledWith(THREAD_A, 'live', 'run-1')
    commits.mockClear()
    view.rerender(tree('thread-b'))
    await flush()
    view.rerender(tree(THREAD_A))
    await flush()
    expect(commits.mock.calls).toEqual([
      ['thread-b', null, null],
      [THREAD_A, null, null],
    ])
  })

  it('confirms with the shared edited content', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.saveKnowledgeDocDraft.mockResolvedValue(undefined)
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', stage: 'document' }),
    )

    const harness = renderProvider()
    await flush()
    expect(screen.getByText('probe')).toBeInTheDocument()

    act(() => harness.value.setEditorContent('# 编辑后大纲'))
    await act(() => harness.value.confirm())

    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
      'run-1',
      '# 编辑后大纲',
    )
    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith('run-1', {
      outline: '# 编辑后大纲',
    })
  })

  it('falls back to the run outline when nothing was edited', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.saveKnowledgeDocDraft.mockResolvedValue(undefined)
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', stage: 'document' }),
    )

    const harness = renderProvider()
    await flush()
    await act(() => harness.value.confirm())

    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith('run-1', {
      outline: '# 生成大纲',
    })
  })

  it('confirms the persisted draft when nothing was edited', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ draft: '# 草稿大纲' }),
    ])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.saveKnowledgeDocDraft.mockResolvedValue(undefined)
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'running', stage: 'document' }),
    )

    const harness = renderProvider()
    await flush()
    await act(() => harness.value.confirm())

    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
      'run-1',
      '# 草稿大纲',
    )
    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith('run-1', {
      outline: '# 草稿大纲',
    })
  })

  it('cancels the pending draft save when confirming', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.saveKnowledgeDocDraft.mockResolvedValue(undefined)
    // 刷新滞后：resume 后仍返回同一阶段，阶段切换的清理不会掩盖 confirm 自身的取消。
    apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())

    const harness = renderProvider()
    await flush()

    act(() => harness.value.setEditorContent('# 编辑中'))
    await act(() => harness.value.confirm())
    await act(() => vi.advanceTimersByTimeAsync(2000))

    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledTimes(1)
    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
      'run-1',
      '# 编辑中',
    )
  })

  it('starts a new run when the latest run is finished', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'success', stage: 'saved' }),
    ])
    apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-new' })
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ runId: 'run-new', status: 'running', stage: 'outline' }),
    )

    const harness = renderProvider()
    await flush()
    await act(() => harness.value.startOrOpen())

    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledWith(THREAD_A)
    expect(harness.onOpenPanel).toHaveBeenCalled()
  })

  it('only reloads when a run is still active', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'running', stage: 'outline', outline: null }),
    ])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())

    const harness = renderProvider()
    await flush()
    const listCalls = apiMocks.listKnowledgeDocRuns.mock.calls.length

    await act(() => harness.value.startOrOpen())

    expect(apiMocks.startKnowledgeDocRun).not.toHaveBeenCalled()
    expect(apiMocks.listKnowledgeDocRuns).toHaveBeenCalledTimes(listCalls + 1)
    expect(harness.onOpenPanel).toHaveBeenCalled()
  })

  it('does not start a run when refreshing the list fails', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])

    const harness = renderProvider()
    await flush()

    apiMocks.listKnowledgeDocRuns.mockRejectedValueOnce(new Error('网络错误'))
    await act(() => harness.value.startOrOpen())

    expect(apiMocks.startKnowledgeDocRun).not.toHaveBeenCalled()
    expect(harness.onOpenPanel).toHaveBeenCalled()
    expect(harness.value.error).toBe('网络错误')
  })

  it('exposes an optional hook for standalone rendering', async () => {
    const { useOptionalKnowledgeDocContext } =
      await import('./knowledge-doc-context')
    const Probe = () => {
      const value = useOptionalKnowledgeDocContext()
      return <span>{value === null ? 'no-provider' : 'provider'}</span>
    }
    render(<Probe />)
    expect(screen.getByText('no-provider')).toBeInTheDocument()
  })
})

it.each([true, false])(
  'keeps the live anchor on reopen (refresh fails: %s)',
  async fails => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
    apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())
    const harness = renderProvider()
    await flush()
    await act(() => harness.value.startOrOpen('live'))
    if (fails)
      apiMocks.listKnowledgeDocRuns.mockRejectedValueOnce(new Error('offline'))
    else apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    await act(() => harness.value.startOrOpen('another'))
    expect(harness.value.clientAnchorMessageId).toBe('live')
    expect(harness.value.clientAnchorRunId).toBe('run-1')
    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledTimes(1)
  },
)

let TestWorkspace: ReturnType<typeof withWorkspaceScope>

it.each(['', '尚未自动保存'])(
  'protects a local draft %s and resumes autosave on dismissal',
  async content => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    const h = renderProvider()
    await flush()
    act(() => h.value.setEditorContent(content))
    act(() => h.value.requestCancel())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(apiMocks.cancelKnowledgeDocRun).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    await act(() => vi.advanceTimersByTimeAsync(900))
    expect(h.value.editorDraft?.content).toBe(content)
    if (content)
      expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
        'run-1',
        content,
      )
    act(() => h.value.requestCancel())
    apiMocks.cancelKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'cancelled', stage: null }),
    )
    fireEvent.click(screen.getByRole('button', { name: '放弃生成' }))
    await flush()
    expect(apiMocks.cancelKnowledgeDocRun).toHaveBeenCalledWith('run-1', true)
    expect(h.value.blocksSend).toBe(false)
    expect(h.value.editorDraft).toBeNull()
  },
)

it('asks about a remote draft and keeps edits when cancellation fails', async () => {
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
  apiMocks.cancelKnowledgeDocRun
    .mockRejectedValueOnce(
      new ConversationApiError(
        'draft',
        409,
        null,
        'DRAFT_CONFIRMATION_REQUIRED',
      ),
    )
    .mockRejectedValueOnce(new Error('offline'))
  const h = renderProvider()
  await flush()
  act(() => h.value.requestCancel())
  await flush()
  expect(apiMocks.cancelKnowledgeDocRun).toHaveBeenCalledWith('run-1', false)
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
  act(() => h.value.setEditorContent('草稿'))
  act(() => h.value.requestCancel())
  fireEvent.click(screen.getByRole('button', { name: '放弃生成' }))
  await flush()
  expect(h.value.blocksSend).toBe(true)
  expect(h.value.error).toBeTruthy()
  expect(h.value.editorDraft?.content).toBe('草稿')
})

it('serializes command preflight and blocks sending immediately', async () => {
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
  apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
  apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())
  const h = renderProvider()
  await flush()
  act(() => {
    void h.value.startOrOpen()
    void h.value.startOrOpen()
  })
  expect(h.value.blocksSend).toBe(true)
  await flush()
  expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledTimes(1)
  expect(h.onOpenPanel).toHaveBeenCalledTimes(1)
})

it('does not start over an earlier unfinished run found during preflight', async () => {
  apiMocks.listKnowledgeDocRuns
    .mockResolvedValueOnce([])
    .mockResolvedValue([
      makeRun({ runId: 'latest', status: 'failed' }),
      makeRun(),
    ])
  const h = renderProvider()
  await flush()
  await act(() => h.value.startOrOpen())
  expect(apiMocks.startKnowledgeDocRun).not.toHaveBeenCalled()
  expect(h.value.run?.runId).toBe('run-1')
  expect(h.value.blocksSend).toBe(true)
})

it('waits for the in-flight draft save and prevents delayed writes after discard', async () => {
  let finish!: () => void
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
  apiMocks.saveKnowledgeDocDraft.mockReturnValue(
    new Promise<void>(resolve => {
      finish = resolve
    }),
  )
  apiMocks.cancelKnowledgeDocRun.mockResolvedValue(
    makeRun({ status: 'cancelled', stage: null }),
  )
  const h = renderProvider()
  await flush()
  act(() => h.value.setEditorContent('第一次编辑'))
  await act(() => vi.advanceTimersByTimeAsync(800))
  act(() => h.value.setEditorContent('第二次编辑'))
  act(() => h.value.requestCancel())
  fireEvent.click(screen.getByRole('button', { name: '放弃生成' }))
  expect(apiMocks.cancelKnowledgeDocRun).not.toHaveBeenCalled()
  await act(async () => finish())
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(apiMocks.cancelKnowledgeDocRun).toHaveBeenCalledOnce()
  expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledOnce()
})

it('rechecks the review stage when another window saved a draft before our first poll', async () => {
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([
    makeRun({ status: 'running', outline: null }),
  ])
  apiMocks.cancelKnowledgeDocRun.mockRejectedValueOnce(
    new ConversationApiError('draft', 409, null, 'DRAFT_CONFIRMATION_REQUIRED'),
  )
  const h = renderProvider()
  await flush()
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([
    makeRun({ draft: '来自另一窗口' }),
  ])
  act(() => h.value.requestCancel())
  await flush()
  expect(h.value.run?.draft).toBe('来自另一窗口')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(apiMocks.cancelKnowledgeDocRun).toHaveBeenCalledTimes(1)
})

it('discards delayed changes and ignores an old editor after switching runs', async () => {
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
  const h = renderProvider()
  await flush()
  const edit = h.value.setEditorContent
  act(() => edit('first'))
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun({ runId: 'run-2' })])
  await act(() => h.value.reload())
  await flush()
  expect(h.value.run?.runId).toBe('run-2')
  act(() => edit('late edit'))
  await act(() => vi.advanceTimersByTimeAsync(810))
  expect(apiMocks.saveKnowledgeDocDraft).not.toHaveBeenCalled()
  expect(h.value.editorDraft).toBeNull()
  act(() => h.value.setEditorContent('second'))
  await act(() => vi.advanceTimersByTimeAsync(800))
  expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith('run-2', 'second')
})
