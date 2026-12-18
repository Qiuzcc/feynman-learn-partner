import { withWorkspaceScope } from '@/test/workspace-scope'
import { testScope } from '@/test/scope'
import { useLayoutEffect } from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocRun } from '@feynman-learn-partner/contracts'
import {
  KnowledgeDocProvider,
  useKnowledgeDocContext,
  type KnowledgeDocContextValue,
} from './knowledge-doc-context'

const apiMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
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
    stats: { messageCount: 1, sourceCount: 0 },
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
    <TestWorkspace><KnowledgeDocProvider
      threadId={THREAD_A}
      onOpenPanel={onOpenPanel}
    >
      <Probe />
    </KnowledgeDocProvider></TestWorkspace>,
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
    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith(
      'run-1',
      { outline: '# 编辑后大纲' },
    )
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

    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith(
      'run-1',
      { outline: '# 生成大纲' },
    )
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
    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith(
      'run-1',
      { outline: '# 草稿大纲' },
    )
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

    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledWith(
      THREAD_A,
    )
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

it.each([true, false])('keeps the live anchor on reopen (refresh fails: %s)', async fails => {
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
  apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
  apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())
  const harness = renderProvider()
  await flush()
  await act(() => harness.value.startOrOpen('live'))
  if (fails) apiMocks.listKnowledgeDocRuns.mockRejectedValueOnce(new Error('offline'))
  else apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
  await act(() => harness.value.startOrOpen('another'))
  expect(harness.value.clientAnchorMessageId).toBe('live')
  expect(harness.value.clientAnchorRunId).toBe('run-1')
  expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledTimes(1)
})

const TestWorkspace = withWorkspaceScope(testScope)
