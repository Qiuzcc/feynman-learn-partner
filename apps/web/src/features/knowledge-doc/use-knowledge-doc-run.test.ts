import { withWorkspaceScope } from '@/test/workspace-scope'
import { testScope } from '@/test/scope'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocRun } from '@/lib/http/rpc-types'
import { useKnowledgeDocRun } from './use-knowledge-doc-run'
import { currentStepId } from './knowledge-doc-steps'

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
const THREAD_B = 'thread-b'

function makeRun(overrides: Partial<KnowledgeDocRun> = {}): KnowledgeDocRun {
  return {
    runId: 'run-1',
    threadId: THREAD_A,
    status: 'suspended',
    stage: 'outline',
    outline: '# 标题',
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

let scope: typeof testScope
beforeEach(() => {
  scope = { ...testScope, signal: new AbortController().signal }
  vi.useFakeTimers()
  for (const mock of Object.values(apiMocks)) mock.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

function renderUseRun(threadId = THREAD_A) {
  return renderHook(
    (props: { threadId: string }) =>
      useKnowledgeDocRun({ threadId: props.threadId }),
    { initialProps: { threadId }, wrapper: withWorkspaceScope(scope) },
  )
}

describe('useKnowledgeDocRun', () => {
  it('loads the latest run for the thread', async () => {
    const run = makeRun()
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([run])

    const { result } = renderUseRun()
    await flush()

    expect(result.current.loading).toBe(false)
    expect(result.current.run).toEqual(run)
    expect(result.current.error).toBeNull()
    expect(apiMocks.listKnowledgeDocRuns).toHaveBeenCalledWith(THREAD_A)
  })

  it('reports no run when the thread has none', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])

    const { result } = renderUseRun()
    await flush()

    expect(result.current.loading).toBe(false)
    expect(result.current.run).toBeNull()
  })

  it('polls less often while waiting for review', async () => {
    const running = makeRun({
      status: 'running',
      stage: 'outline',
      outline: null,
    })
    const suspended = makeRun()
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([running])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(suspended)

    const { result } = renderUseRun()
    await flush()
    expect(result.current.run?.status).toBe('running')

    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(apiMocks.getKnowledgeDocRun).toHaveBeenCalledTimes(1)
    await flush()
    expect(result.current.run).toEqual(suspended)

    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(apiMocks.getKnowledgeDocRun).toHaveBeenCalledTimes(2)
  })

  it('start creates a run and refreshes state', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
    apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-new' })
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ runId: 'run-new', status: 'running', outline: null }),
    )

    const { result } = renderUseRun()
    await flush()

    await act(() => result.current.start())
    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledWith(THREAD_A)
    expect(result.current.run?.runId).toBe('run-new')
  })

  it('exposes all runs newest first and reloads the list', async () => {
    const newest = makeRun({ runId: 'run-2' })
    const older = makeRun({ runId: 'run-1' })
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([newest, older])

    const { result } = renderUseRun()
    await flush()

    expect(result.current.runs.map(run => run.runId)).toEqual([
      'run-2',
      'run-1',
    ])
    expect(result.current.run?.runId).toBe('run-2')

    const before = apiMocks.listKnowledgeDocRuns.mock.calls.length
    await act(() => result.current.reload())
    expect(apiMocks.listKnowledgeDocRuns).toHaveBeenCalledTimes(before + 1)
  })

  it('loads a legacy run without anchor or message count', async () => {
    const legacy = makeRun({
      anchorMessageId: null,
      hasAnchor: false,
      stats: { messageCount: null },
    })
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([legacy])

    const { result } = renderUseRun()
    await flush()

    expect(result.current.run?.anchorMessageId).toBeNull()
    expect(result.current.run?.stats.messageCount).toBeNull()
  })

  it('returns null when reloading fails and keeps the current run', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])

    const { result } = renderUseRun()
    await flush()

    apiMocks.listKnowledgeDocRuns.mockRejectedValueOnce(new Error('网络错误'))
    let reloaded: KnowledgeDocRun[] | null = []
    await act(async () => {
      reloaded = await result.current.reload()
    })

    await flush()
    expect(reloaded).toBeNull()
    expect(result.current.run?.runId).toBe('run-1')
    expect(result.current.error).toBe('网络错误')
  })

  it('正文受限时重新展示同一步的审定稿，允许继续编辑', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    const issue = {
      code: 'public_service_unavailable',
      error: 'public_service_unavailable',
      service: 'model',
    } as const
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({ draft: '# 审定稿', blocked: { stage: 'document', issue } }),
    )
    const { result } = renderUseRun()
    await flush()
    await act(() => result.current.resume({ outline: '# 审定稿' }))
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.run?.status).toBe('suspended')
    expect(result.current.run?.draft).toBe('# 审定稿')
    expect(result.current.issue).toEqual(issue)
  })

  it('保存与导入竞争失败时显示原稿和可重试错误', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ stage: 'document', document: 'draft' }),
    ])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.getKnowledgeDocRun.mockResolvedValue(
      makeRun({
        stage: 'document',
        document: 'draft',
        draft: 'edited',
        error: 'save error',
      }),
    )
    const { result } = renderUseRun()
    await flush()
    await act(() => result.current.resume({ document: 'edited' }))
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.error).toBe('save error')
    expect(result.current.run?.draft).toBe('edited')
  })
  it('resume keeps polling when the first read still returns the suspended snapshot', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.getKnowledgeDocRun
      .mockResolvedValueOnce(makeRun())
      .mockResolvedValueOnce(
        makeRun({ status: 'suspended', stage: 'document', document: '# 文档' }),
      )

    const { result } = renderUseRun()
    await flush()
    expect(result.current.run?.status).toBe('suspended')

    await act(() => result.current.resume({ outline: '# 新标题' }))
    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith('run-1', {
      outline: '# 新标题',
    })
    expect(result.current.run?.status).toBe('running')
    expect(apiMocks.getKnowledgeDocRun).not.toHaveBeenCalled()

    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.run?.status).toBe('running')
    expect(result.current.run?.stage).toBe('outline')
    expect(currentStepId(result.current.run!)).toBe('generate-document')

    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.run?.status).toBe('suspended')
    expect(result.current.run?.stage).toBe('document')
  })

  it('advances to saving immediately after document confirmation', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ stage: 'document', document: '# 文档' }),
    ])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    const { result } = renderUseRun()
    await flush()
    await act(() => result.current.resume({ document: '# 文档' }))
    expect(currentStepId(result.current.run!)).toBe('save-document')
  })

  it('saveDraft forwards content', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.saveKnowledgeDocDraft.mockResolvedValue(undefined)

    const { result } = renderUseRun()
    await flush()
    expect(result.current.run).not.toBeNull()

    await act(() => result.current.saveDraft('草稿'))
    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith('run-1', '草稿')
  })

  it('ignores late responses from a previous thread', async () => {
    let resolveA: (runs: KnowledgeDocRun[]) => void = () => {}
    const pendingA = new Promise<KnowledgeDocRun[]>(resolve => {
      resolveA = resolve
    })
    const runB = makeRun({ runId: 'run-b', threadId: THREAD_B })
    apiMocks.listKnowledgeDocRuns.mockImplementation((threadId: string) =>
      threadId === THREAD_A ? pendingA : Promise.resolve([runB]),
    )

    const { result, rerender } = renderUseRun()
    rerender({ threadId: THREAD_B })
    await flush()
    expect(result.current.run).toEqual(runB)

    await act(async () => {
      resolveA([makeRun()])
      await Promise.resolve()
    })
    expect(result.current.run).toEqual(runB)
  })

  it('flags a long-running generation as stale and clears on suspend', async () => {
    const running = makeRun({ status: 'running', outline: null })
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([running])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(running)

    const { result } = renderUseRun()
    await flush()
    expect(result.current.run?.status).toBe('running')
    expect(result.current.stale).toBe(false)

    await act(() => vi.advanceTimersByTimeAsync(121_500))
    expect(result.current.stale).toBe(true)

    apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.stale).toBe(false)
  })

  it('does not restart a stale run', async () => {
    const running = makeRun({ status: 'running' })
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([running])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(running)
    const { result } = renderUseRun()
    await flush()
    await act(() => vi.advanceTimersByTimeAsync(121_500))
    await act(async () => {
      await result.current.start()
    })
    expect(apiMocks.startKnowledgeDocRun).not.toHaveBeenCalled()
  })

  it('selects the active run without reordering history and ignores a stale poll', async () => {
    const older = makeRun({ status: 'running' })
    const recent = makeRun({ runId: 'new', status: 'failed' })
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([recent, older])
    let finish!: (run: KnowledgeDocRun) => void
    apiMocks.getKnowledgeDocRun.mockReturnValue(
      new Promise(resolve => {
        finish = resolve
      }),
    )
    apiMocks.cancelKnowledgeDocRun.mockResolvedValue({
      ...older,
      status: 'cancelled',
    })
    const { result } = renderUseRun()
    await flush()
    expect(result.current.run).toEqual(older)
    await act(() => vi.advanceTimersByTimeAsync(1500))
    await act(async () => {
      await result.current.cancel(older.runId, false)
    })
    await act(async () => finish(older))
    expect(result.current.runs.map(item => item.status)).toEqual([
      'failed',
      'cancelled',
    ])
  })

  it('rechecks accepted cancellations until terminal, then stops', async () => {
    const cancelling = makeRun({ status: 'cancelling' })
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([cancelling])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(cancelling)
    apiMocks.cancelKnowledgeDocRun.mockResolvedValue(
      makeRun({ status: 'cancelled' }),
    )
    const { result } = renderUseRun()
    await flush()
    expect(result.current.cancelling).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(result.current.run?.status).toBe('cancelled')
    await act(() => vi.advanceTimersByTimeAsync(20000))
    expect(apiMocks.cancelKnowledgeDocRun).toHaveBeenCalledTimes(1)
  })

  it('ignores cancellation completion after switching threads and reloads only on visibility', async () => {
    const other = makeRun({ threadId: THREAD_B, runId: 'b' })
    apiMocks.listKnowledgeDocRuns
      .mockResolvedValueOnce([makeRun()])
      .mockResolvedValue([other])
    let finish!: (run: KnowledgeDocRun) => void
    apiMocks.cancelKnowledgeDocRun.mockReturnValue(
      new Promise(resolve => {
        finish = resolve
      }),
    )
    const { result, rerender } = renderUseRun()
    await flush()
    act(() => {
      void result.current.cancel('run-1', false)
    })
    rerender({ threadId: THREAD_B })
    await flush()
    await act(async () => finish(makeRun({ status: 'cancelled' })))
    expect(result.current.run).toEqual(other)
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(result.current.run).toEqual(other)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
    await flush()
    expect(result.current.run).toBeNull()
  })

  it('surfaces load errors', async () => {
    apiMocks.listKnowledgeDocRuns.mockRejectedValue(new Error('网络错误'))

    const { result } = renderUseRun()
    await flush()

    expect(result.current.loading).toBe(false)
    expect(result.current.error).toBe('网络错误')
  })

  it('stops polling after unmount', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([
      makeRun({ status: 'running', outline: null }),
    ])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())

    const { unmount } = renderUseRun()
    await flush()
    expect(apiMocks.listKnowledgeDocRuns).toHaveBeenCalled()
    unmount()

    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(apiMocks.getKnowledgeDocRun).not.toHaveBeenCalled()
  })
})

it('shares the cached list and rejects a late poll after visibility recovery', async () => {
  const running = makeRun({ status: 'running' })
  const late = Promise.withResolvers<KnowledgeDocRun>()
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([running])
  apiMocks.getKnowledgeDocRun.mockReturnValueOnce(late.promise)
  const { result } = renderUseRun()
  await flush()
  const client = getWorkspaceQueryClient(scope)
  expect(client.getQueryData(['knowledge-doc', 'runs', THREAD_A])).toBe(
    result.current.runs,
  )
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('hidden')
  try {
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(apiMocks.getKnowledgeDocRun).toHaveBeenCalledTimes(1)
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])
    visibility.mockReturnValue('visible')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
    await flush()
    await act(async () => late.resolve(running))
    expect(result.current.run).toBeNull()
    expect(client.getQueryData(['knowledge-doc', 'runs', THREAD_A])).toEqual([])
  } finally {
    visibility.mockRestore()
  }
})
it('backs off cancellation attempts independently of progress reads', async () => {
  const cancelling = makeRun({ status: 'cancelling' })
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([cancelling])
  apiMocks.getKnowledgeDocRun.mockResolvedValue(cancelling)
  apiMocks.cancelKnowledgeDocRun.mockResolvedValue(cancelling)
  renderUseRun()
  await flush()
  for (const [count, delay] of [5000, 10000, 20000, 20000].entries()) {
    await act(() => vi.advanceTimersByTimeAsync(delay - 1))
    expect(apiMocks.cancelKnowledgeDocRun).toHaveBeenCalledTimes(count)
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(apiMocks.cancelKnowledgeDocRun).toHaveBeenCalledTimes(count + 1)
  }
})
