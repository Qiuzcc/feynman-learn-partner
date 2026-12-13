import type { MastraCompositeStore } from '@mastra/core/storage'
import { describe, expect, it, vi } from 'vitest'

import {
  DEFAULT_OBSERVABILITY_MAX_TRACES,
  parseObservabilityMaxTraces,
  pruneObservabilityTraces,
} from './observability-maintenance'

type FakeTrace = {
  traceId: string
  status: 'running' | 'success' | 'error'
}

function fakeStorage(traces: FakeTrace[], total = traces.length) {
  const listTracesLight = vi.fn(
    async ({ pagination }: { pagination: { page: number; perPage: number } }) => {
      const start = (pagination.page - 1) * pagination.perPage
      const spans = traces.slice(start, start + pagination.perPage)
      return {
        spans,
        pagination: {
          total,
          page: pagination.page,
          perPage: pagination.perPage,
          hasMore: start + spans.length < total,
        },
      }
    },
  )
  const batchDeleteTraces = vi.fn(async (_args: { traceIds: string[] }) => {})
  const getStore = vi.fn(async () => ({ listTracesLight, batchDeleteTraces }))
  const storage = { getStore } as unknown as MastraCompositeStore
  return { storage, getStore, listTracesLight, batchDeleteTraces }
}

function completedTraces(count: number): FakeTrace[] {
  return Array.from({ length: count }, (_, index) => ({
    traceId: `trace-${index + 1}`,
    status: 'success',
  }))
}

describe('parseObservabilityMaxTraces', () => {
  it('uses the default when unset and accepts positive integers', () => {
    expect(parseObservabilityMaxTraces(undefined)).toBe(
      DEFAULT_OBSERVABILITY_MAX_TRACES,
    )
    expect(parseObservabilityMaxTraces('25000')).toBe(25_000)
  })

  it.each(['0', '-1', '1.5', 'not-a-number', 'Infinity'])(
    'rejects invalid value %s',
    value => {
      expect(() => parseObservabilityMaxTraces(value)).toThrow(
        /MASTRA_OBSERVABILITY_MAX_TRACES/,
      )
    },
  )
})

describe('pruneObservabilityTraces', () => {
  it('deletes the oldest completed traces when the cap is exceeded', async () => {
    const { storage, batchDeleteTraces } = fakeStorage(completedTraces(4))

    await expect(pruneObservabilityTraces(storage, 2)).resolves.toBe(2)

    expect(batchDeleteTraces).toHaveBeenCalledWith({
      traceIds: ['trace-1', 'trace-2'],
    })
  })

  it('skips running traces and deletes the next oldest completed traces', async () => {
    const traces: FakeTrace[] = [
      { traceId: 'running', status: 'running' },
      ...completedTraces(3),
    ]
    const { storage, batchDeleteTraces } = fakeStorage(traces)

    await expect(pruneObservabilityTraces(storage, 2)).resolves.toBe(2)

    expect(batchDeleteTraces).toHaveBeenCalledWith({
      traceIds: ['trace-1', 'trace-2'],
    })
  })

  it('does nothing when the trace count is within the cap', async () => {
    const { storage, batchDeleteTraces } = fakeStorage(completedTraces(4))

    await expect(pruneObservabilityTraces(storage, 10)).resolves.toBe(0)

    expect(batchDeleteTraces).not.toHaveBeenCalled()
  })

  it('does nothing when observability storage is unavailable', async () => {
    const getStore = vi.fn(async () => undefined)
    const storage = { getStore } as unknown as MastraCompositeStore

    await expect(pruneObservabilityTraces(storage, 1)).resolves.toBe(0)
  })

  it('splits deletion into batches of at most 1000 trace ids', async () => {
    const { storage, batchDeleteTraces } = fakeStorage(completedTraces(1002))

    await expect(pruneObservabilityTraces(storage, 1)).resolves.toBe(1001)

    expect(batchDeleteTraces).toHaveBeenCalledTimes(2)
    expect(batchDeleteTraces.mock.calls[0]?.[0].traceIds).toHaveLength(1000)
    expect(batchDeleteTraces.mock.calls[1]?.[0].traceIds).toEqual(['trace-1001'])
  })
})
