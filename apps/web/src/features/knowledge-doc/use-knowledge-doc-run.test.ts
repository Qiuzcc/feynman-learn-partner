import { testScope } from '@/test/scope'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocRun } from '@feynman-learn-partner/contracts'
import { useKnowledgeDocRun } from './use-knowledge-doc-run'

const apiMocks = vi.hoisted(() => ({
  listKnowledgeDocRuns: vi.fn(),
  getKnowledgeDocRun: vi.fn(),
  startKnowledgeDocRun: vi.fn(),
  resumeKnowledgeDocRun: vi.fn(),
  saveKnowledgeDocDraft: vi.fn(),
}))

vi.mock('@/features/chat/conversations-provider', () => ({
  useConversations: () => ({ scope: testScope }),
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
    stats: { messageCount: 1, sourceCount: 0 },
    ...overrides,
  }
}

beforeEach(() => {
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
    { initialProps: { threadId } },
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
    expect(apiMocks.listKnowledgeDocRuns).toHaveBeenCalledWith(
      THREAD_A,
    )
  })

  it('reports no run when the thread has none', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([])

    const { result } = renderUseRun()
    await flush()

    expect(result.current.loading).toBe(false)
    expect(result.current.run).toBeNull()
  })

  it('polls while running and stops once suspended', async () => {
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
    expect(result.current.run).toEqual(suspended)

    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(apiMocks.getKnowledgeDocRun).toHaveBeenCalledTimes(1)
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
    expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledWith(
      THREAD_A,
    )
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

    await act(() => result.current.reload())
    expect(apiMocks.listKnowledgeDocRuns).toHaveBeenCalledTimes(2)
  })

  it('loads a legacy run without anchor or message count', async () => {
    const legacy = makeRun({
      anchorMessageId: null,
      hasAnchor: false,
      stats: { messageCount: null, sourceCount: 0 },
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

    expect(reloaded).toBeNull()
    expect(result.current.run?.runId).toBe('run-1')
    expect(result.current.error).toBe('网络错误')
  })

  it('resume keeps polling when the first read still returns the suspended snapshot', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
    apiMocks.getKnowledgeDocRun
      .mockResolvedValueOnce(makeRun())
      .mockResolvedValueOnce(makeRun({ status: 'suspended', stage: 'document', document: '# 文档' }))

    const { result } = renderUseRun()
    await flush()
    expect(result.current.run?.status).toBe('suspended')

    await act(() => result.current.resume({ outline: '# 新标题' }))
    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith(
      'run-1',
      { outline: '# 新标题' },
    )
    expect(result.current.run?.status).toBe('running')
    expect(apiMocks.getKnowledgeDocRun).not.toHaveBeenCalled()

    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.run?.status).toBe('running')
    expect(result.current.run?.stage).toBe('outline')

    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.run?.status).toBe('suspended')
    expect(result.current.run?.stage).toBe('document')
  })

  it('saveDraft forwards content', async () => {
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
    apiMocks.saveKnowledgeDocDraft.mockResolvedValue(undefined)

    const { result } = renderUseRun()
    await flush()
    expect(result.current.run).not.toBeNull()

    await act(() => result.current.saveDraft('草稿'))
    expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
      'run-1',
      '草稿',
    )
  })

  it('ignores late responses from a previous thread', async () => {
    let resolveA: (runs: KnowledgeDocRun[]) => void = () => {}
    const pendingA = new Promise<KnowledgeDocRun[]>(resolve => {
      resolveA = resolve
    })
    const runB = makeRun({ runId: 'run-b', threadId: THREAD_B })
    apiMocks.listKnowledgeDocRuns.mockImplementation(
      (threadId: string) =>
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

  it('resets staleness when a retry starts a new run', async () => {
    const running = makeRun({ status: 'running', outline: null })
    apiMocks.listKnowledgeDocRuns.mockResolvedValue([running])
    apiMocks.getKnowledgeDocRun.mockResolvedValue(running)

    const { result } = renderUseRun()
    await flush()
    await act(() => vi.advanceTimersByTimeAsync(121_500))
    expect(result.current.stale).toBe(true)

    const retried = makeRun({
      runId: 'run-2',
      status: 'running',
      outline: null,
    })
    apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-2' })
    apiMocks.getKnowledgeDocRun.mockResolvedValue(retried)
    await act(() => result.current.start())
    expect(result.current.stale).toBe(false)

    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.stale).toBe(false)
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
