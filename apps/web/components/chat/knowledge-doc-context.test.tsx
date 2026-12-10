import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocRun } from '@/lib/knowledge-doc-api'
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

vi.mock('@/lib/knowledge-doc-api', () => apiMocks)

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
    <KnowledgeDocProvider
      resourceId={RESOURCE_ID}
      threadId={THREAD_A}
      onOpenPanel={onOpenPanel}
    >
      <Probe />
    </KnowledgeDocProvider>,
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
      RESOURCE_ID,
      'run-1',
      '# 编辑后大纲',
    )
    expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith(
      RESOURCE_ID,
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
      RESOURCE_ID,
      'run-1',
      { outline: '# 生成大纲' },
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
      RESOURCE_ID,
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

  it('exposes an optional hook for standalone rendering', async () => {
    const { useOptionalKnowledgeDocContext } = await import(
      './knowledge-doc-context'
    )
    const Probe = () => {
      const value = useOptionalKnowledgeDocContext()
      return <span>{value === null ? 'no-provider' : 'provider'}</span>
    }
    render(<Probe />)
    expect(screen.getByText('no-provider')).toBeInTheDocument()
  })
})
