import type { AssistantRuntime } from '@assistant-ui/react'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import {
  MAX_CONCURRENT_RUNS,
  useChatRuntimeRegistry,
  type ChatRuntimeRecord,
} from './chat-runtime-registry'

function runtime(running = false) {
  return {
    thread: {
      getState: () => ({ isRunning: running }),
      cancelRun: vi.fn(),
    },
  } as unknown as AssistantRuntime
}

function record(
  runtimeKey: string,
  overrides: Partial<ChatRuntimeRecord> = {},
): ChatRuntimeRecord {
  return {
    runtimeKey,
    threadId: runtimeKey,
    runtime: null,
    isRunning: false,
    initialMessages: [],
    initialPage: { hasMore: false, nextCursor: null },
    ...overrides,
  }
}

describe('useChatRuntimeRegistry', () => {
  it('admits a fourth run after releasing a reservation', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    act(() => {
      for (const key of ['a', 'b', 'c']) {
        expect(result.current.tryReserveRun(key, key)).toBe(true)
      }
      expect(result.current.tryReserveRun('d', 'd')).toBe(false)
      result.current.releaseRun('a')
      expect(result.current.tryReserveRun('d', 'd')).toBe(true)
    })
  })

  it('activates records and preserves a live runtime when reactivated', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    const live = runtime(true)

    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.attachRuntime('a', live)
      result.current.updateRuntimeRunning('a', true)
      result.current.activateRuntime(record('a'))
    })

    expect(result.current.activeRuntimeKey).toBe('a')
    expect(result.current.records).toHaveLength(1)
    expect(result.current.records[0]).toMatchObject({
      runtimeKey: 'a',
      runtime: live,
      isRunning: true,
    })
  })

  it('keeps the active runtime but evicts an inactive stopped runtime', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())

    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.attachRuntime('a', runtime(true))
      result.current.updateRuntimeRunning('a', true)
      result.current.activateRuntime(record('b'))
      result.current.attachRuntime('b', runtime(true))
      result.current.updateRuntimeRunning('b', true)
      result.current.updateRuntimeRunning('a', false)
    })

    expect(result.current.records.map(item => item.runtimeKey)).toEqual(['b'])

    act(() => result.current.updateRuntimeRunning('b', false))
    expect(result.current.records.map(item => item.runtimeKey)).toEqual(['b'])
  })

  it('reserves at most three runs and counts a repeated key once', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())

    act(() => {
      expect(result.current.tryReserveRun('a', 'a')).toBe(true)
      expect(result.current.tryReserveRun('a', 'a')).toBe(true)
      expect(result.current.tryReserveRun('b', 'b')).toBe(true)
      expect(result.current.tryReserveRun('c', 'c')).toBe(true)
      expect(result.current.tryReserveRun('d', 'd')).toBe(false)
    })

    expect(result.current.runningCount).toBe(MAX_CONCURRENT_RUNS)
    expect(result.current.canStartRun).toBe(false)
    expect(result.current.runningThreadIds).toEqual(['a', 'b', 'c'])
  })

  it('converts reservations to running without changing the count', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())

    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.tryReserveRun('a', 'a')
      result.current.updateRuntimeRunning('a', true)
    })

    expect(result.current.runningCount).toBe(1)
    expect(result.current.runningRuntimeKeys).toEqual(['a'])

    act(() => result.current.releaseRun('a'))
    expect(result.current.runningCount).toBe(1)

    act(() => result.current.updateRuntimeRunning('a', false))
    expect(result.current.runningCount).toBe(0)
    expect(result.current.canStartRun).toBe(true)
  })

  it('merges reserved and running thread ids without duplicates', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())

    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.tryReserveRun('a', 'a')
      result.current.updateRuntimeRunning('a', true)
      result.current.tryReserveRun('b', 'b')
    })

    expect(result.current.runningThreadIds).toEqual(['a', 'b'])
    expect(result.current.runningCount).toBe(2)
  })

  it('updates the thread id on both the record and its reservation', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    const live = runtime(true)

    act(() => {
      result.current.activateRuntime(record('draft:1', { threadId: 'new' }))
      result.current.attachRuntime('draft:1', live)
      result.current.tryReserveRun('draft:1', 'new')
      result.current.updateRuntimeThread('draft:1', 'thread-a')
    })

    expect(result.current.records[0]).toMatchObject({
      runtimeKey: 'draft:1',
      threadId: 'thread-a',
      runtime: live,
    })
    expect(result.current.runningThreadIds).toEqual(['thread-a'])
  })

  it('looks up live records atomically instead of from a stale snapshot', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.attachRuntime('a', runtime(true))
      result.current.updateRuntimeRunning('a', true)
      result.current.activateRuntime(record('b'))
    })
    const staleRecords = result.current.records

    act(() => result.current.updateRuntimeRunning('a', false))

    expect(staleRecords.some(item => item.runtimeKey === 'a')).toBe(true)
    expect(result.current.getRuntimeForThread('a')).toBeNull()
    expect(result.current.getRuntimeForThread('b')).not.toBeNull()
  })

  it('does not replace the records snapshot for an unchanged running state', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    act(() => result.current.activateRuntime(record('a')))
    const before = result.current.records

    act(() => result.current.updateRuntimeRunning('a', false))

    expect(result.current.records).toBe(before)
  })

  it('cancels every running runtime when detached', () => {
    const { result } = renderHook(() => useChatRuntimeRegistry())
    const a = runtime(true)
    const b = runtime(true)

    act(() => {
      result.current.activateRuntime(record('a'))
      result.current.attachRuntime('a', a)
      result.current.updateRuntimeRunning('a', true)
      result.current.activateRuntime(record('b'))
      result.current.attachRuntime('b', b)
      result.current.updateRuntimeRunning('b', true)
      result.current.detachAll()
    })

    expect(a.thread.cancelRun).toHaveBeenCalledTimes(1)
    expect(b.thread.cancelRun).toHaveBeenCalledTimes(1)
    expect(result.current.records).toEqual([])
    expect(result.current.runningCount).toBe(0)
  })
})

it('ignores an old release for a rebound instance', async () => {
  const { result } = renderHook(() => useChatRuntimeRegistry())
  const live = runtime()
  act(() => result.current.activateRuntime(record('a')))
  let latest!: () => void
  await act(async () => {
    const old = result.current.attachRuntime('a', live)
    latest = result.current.attachRuntime('a', live)
    old()
  })
  expect(result.current.records[0]?.runtime).toBe(live)
  await act(async () => {
    latest()
    latest()
  })
  expect(result.current.records[0]).toMatchObject({
    runtime: null,
    runtimeKey: 'a',
  })
  act(() => {
    result.current.detachRuntime('a')
    result.current.attachRuntime('a', live)()
  })
  expect(result.current.records).toEqual([])
})

it.each(['slot', 'scope', 'unmount'])(
  'cancels once when %s leaves first',
  async order => {
    const controller = new AbortController()
    const { result, unmount } = renderHook(() =>
      useChatRuntimeRegistry(controller.signal),
    )
    const live = runtime(true)
    let release!: () => void
    act(() => {
      result.current.activateRuntime(record('a'))
      release = result.current.attachRuntime('a', live)
    })
    if (order === 'unmount') unmount()
    else
      act(() => {
        if (order === 'slot') release()
        controller.abort()
        release()
        expect(live.thread.cancelRun).toHaveBeenCalledOnce()
      })
    await act(async () => {})
    expect(live.thread.cancelRun).toHaveBeenCalledOnce()
    if (order !== 'unmount') expect(result.current.runningCount).toBe(0)
  },
)

it('evicts an inactive draft when its last reservation expires', () => {
  const { result } = renderHook(() => useChatRuntimeRegistry())
  act(() => {
    result.current.activateRuntime(record('a'))
    result.current.tryReserveRun('a', 'a')
    result.current.activateRuntime(record('b'))
    result.current.releaseRun('a')
  })
  expect(result.current.getRuntimeForThread('a')).toBeNull()
})

it('does not reactivate a cancelled workspace from a late callback', () => {
  const controller = new AbortController()
  const { result } = renderHook(() => useChatRuntimeRegistry(controller.signal))
  const registry = result.current
  act(() => controller.abort())
  act(() => registry.activateRuntime(record('late')))
  expect(result.current.records).toEqual([])
  expect(registry.tryReserveRun('late', 'late')).toBe(false)
})

it('publishes synchronous reservations and ignores repeated cleanup', async () => {
  const { createRuntimeStore } = await import('./runtime-store')
  const store = createRuntimeStore()
  const { tryReserveRun, releaseRun, detachAll } = store.getState()
  expect(['a', 'b', 'c', 'd'].map(key => tryReserveRun(key, key))).toEqual([
    true,
    true,
    true,
    false,
  ])
  expect(store.getState().runningCount).toBe(3)
  releaseRun('b')
  releaseRun('b')
  expect(tryReserveRun('d', 'd')).toBe(true)
  expect(store.getState().runningRuntimeKeys).toEqual(['a', 'c', 'd'])
  detachAll()
  detachAll()
  expect(store.getState().runningCount).toBe(0)
})

it('detaches only the active key being removed', async () => {
  const { createRuntimeStore } = await import('./runtime-store')
  const store = createRuntimeStore()
  const r = store.getState()
  r.activateRuntime(record('a', { isRunning: true }))
  r.tryReserveRun('b', 'b')
  r.activateRuntime(record('c'))
  r.detachRuntime('c')
  expect(store.getState().activeRuntimeKey).toBeNull()
  expect(store.getState().runningThreadIds).toEqual(['a', 'b'])
})
