import type { MastraDBMessage } from '@mastra/core/agent'
import type { ObservationalMemoryRecord } from '@mastra/core/storage'
import { RequestContext } from '@mastra/core/request-context'
import type { Memory } from '@mastra/memory'
import { describe, expect, it, vi } from 'vitest'

import {
  deletedTailAffectsObservationalMemory,
  prepareObservationalMemoryForTailMutation,
  rebuildClonedThreadObservationalMemory,
  stripObservationalMemoryMarkers,
} from './observational-memory-maintenance'

function dbMessage({
  id,
  createdAt = new Date('2026-01-01T00:00:00.000Z'),
  parts = [{ type: 'text' as const, text: id }],
}: {
  id: string
  createdAt?: Date
  parts?: MastraDBMessage['content']['parts']
}): MastraDBMessage {
  return {
    id,
    role: 'user',
    createdAt,
    threadId: 'thread-a',
    resourceId: 'resource-a',
    content: { format: 2, parts },
  }
}

function record(
  overrides: Partial<ObservationalMemoryRecord> = {},
): ObservationalMemoryRecord {
  return {
    id: 'om-a',
    scope: 'thread',
    threadId: 'thread-a',
    resourceId: 'resource-a',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    originType: 'initial',
    generationCount: 0,
    activeObservations: 'earlier observations',
    observedMessageIds: [],
    totalTokensObserved: 0,
    observationTokenCount: 0,
    pendingMessageTokens: 0,
    isReflecting: false,
    isObserving: true,
    isBufferingObservation: false,
    isBufferingReflection: false,
    lastBufferedAtTokens: 0,
    lastBufferedAtTime: null,
    config: {},
    ...overrides,
  }
}

function fakeMemory(currentRecord: ObservationalMemoryRecord | null) {
  const calls: string[] = []
  const insertObservationalMemoryRecord = vi.fn(async () => {
    calls.push('restore')
  })
  const om = {
    getRecord: vi.fn(async () => currentRecord),
    clear: vi.fn(async () => {
      calls.push('clear')
    }),
    observe: vi.fn(async () => {
      calls.push('observe')
      return { observed: true, reflected: false, record: currentRecord }
    }),
    getStorage: vi.fn(() => ({ insertObservationalMemoryRecord })),
  }
  const memory = {
    omEngine: Promise.resolve(om),
  } as unknown as Pick<Memory, 'omEngine'>
  return { memory, om, calls, insertObservationalMemoryRecord }
}

describe('stripObservationalMemoryMarkers', () => {
  it('removes only OM marker parts without mutating stored messages', () => {
    const original = dbMessage({
      id: 'u1',
      parts: [
        { type: 'text', text: 'keep' },
        { type: 'data-om-observation-start', data: {} },
        { type: 'data-om-observation-end', data: {} },
      ],
    })

    const stripped = stripObservationalMemoryMarkers([original])

    expect(stripped[0]?.content.parts).toEqual([{ type: 'text', text: 'keep' }])
    expect(original.content.parts).toHaveLength(3)
  })
})

describe('deletedTailAffectsObservationalMemory', () => {
  it('returns false without a record', () => {
    expect(
      deletedTailAffectsObservationalMemory(null, [dbMessage({ id: 'u2' })]),
    ).toBe(false)
  })

  it('detects observed and buffered message ids', () => {
    const deleted = dbMessage({ id: 'u2' })
    expect(
      deletedTailAffectsObservationalMemory(
        record({ observedMessageIds: ['u2'] }),
        [deleted],
      ),
    ).toBe(true)
    expect(
      deletedTailAffectsObservationalMemory(
        record({ bufferedMessageIds: ['u2'] }),
        [deleted],
      ),
    ).toBe(true)
  })

  it('uses the observation cursor as a fallback', () => {
    const deleted = dbMessage({ id: 'u2' })
    expect(
      deletedTailAffectsObservationalMemory(
        record({ lastObservedAt: new Date('2026-01-02T00:00:00.000Z') }),
        [deleted],
      ),
    ).toBe(true)
    expect(
      deletedTailAffectsObservationalMemory(
        record({ lastObservedAt: new Date('2025-12-31T00:00:00.000Z') }),
        [deleted],
      ),
    ).toBe(false)
  })
})

describe('prepareObservationalMemoryForTailMutation', () => {
  it('keeps OM when the deleted tail was not observed', async () => {
    const { memory, om, calls } = fakeMemory(record())

    await prepareObservationalMemoryForTailMutation({
      memory,
      threadId: 'thread-a',
      resourceId: 'resource-a',
      retainedMessages: [dbMessage({ id: 'u1' })],
      deletedMessages: [dbMessage({ id: 'u2' })],
    })

    expect(om.clear).not.toHaveBeenCalled()
    expect(om.observe).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('clears and rebuilds from sanitized retained messages when needed', async () => {
    const { memory, om, calls } = fakeMemory(
      record({ observedMessageIds: ['u2'] }),
    )
    const retained = dbMessage({
      id: 'u1',
      parts: [
        { type: 'text', text: 'keep' },
        { type: 'data-om-observation-end', data: {} },
      ],
    })

    const requestContext = new RequestContext()
    await prepareObservationalMemoryForTailMutation({
      memory,
      threadId: 'thread-a',
      resourceId: 'resource-a',
      requestContext,
      retainedMessages: [retained],
      deletedMessages: [dbMessage({ id: 'u2' })],
    })

    expect(calls).toEqual(['clear', 'observe'])
    expect(om.observe).toHaveBeenCalledWith({
      threadId: 'thread-a',
      resourceId: 'resource-a',
      messages: [
        expect.objectContaining({
          id: 'u1',
          content: expect.objectContaining({
            parts: [{ type: 'text', text: 'keep' }],
          }),
        }),
      ],
      force: true,
      requestContext,
    })
  })

  it('restores the snapshot when rebuilding fails', async () => {
    const snapshot = record({ observedMessageIds: ['u2'] })
    const { memory, om, calls, insertObservationalMemoryRecord } =
      fakeMemory(snapshot)
    om.observe.mockImplementationOnce(async () => {
      calls.push('observe')
      throw new Error('observer failed')
    })

    await expect(
      prepareObservationalMemoryForTailMutation({
        memory,
        threadId: 'thread-a',
        resourceId: 'resource-a',
        retainedMessages: [dbMessage({ id: 'u1' })],
        deletedMessages: [dbMessage({ id: 'u2' })],
      }),
    ).rejects.toMatchObject({
      status: 500,
      code: 'OM_REBUILD_FAILED',
    })

    expect(calls).toEqual(['clear', 'observe', 'restore'])
    expect(insertObservationalMemoryRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'om-a',
        isObserving: false,
        isReflecting: false,
        isBufferingObservation: false,
        isBufferingReflection: false,
      }),
    )
  })
})

describe('rebuildClonedThreadObservationalMemory', () => {
  it('always clears and rebuilds from sanitized cloned messages', async () => {
    const { memory, calls } = fakeMemory(record())

    await rebuildClonedThreadObservationalMemory({
      memory,
      threadId: 'thread-b',
      resourceId: 'resource-a',
      messages: [
        dbMessage({
          id: 'cloned-u1',
          parts: [
            { type: 'text', text: 'keep' },
            { type: 'data-om-observation-start', data: {} },
          ],
        }),
      ],
    })

    expect(calls).toEqual(['clear', 'observe'])
  })
})
