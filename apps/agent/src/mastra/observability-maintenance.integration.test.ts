import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { SpanType } from '@mastra/core/observability'
import { LibSQLStore } from '@mastra/libsql'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAgentMemory } from './memory'
import { createOpenAICompatibleModel } from './model'
import { pruneObservabilityTraces } from './observability-maintenance'

let directory: string
let storage: LibSQLStore
let memory: ReturnType<typeof createAgentMemory>

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'observability-maintenance-'))
  storage = new LibSQLStore({
    id: 'observability-maintenance-storage',
    url: `file:${join(directory, 'mastra.db')}`,
  })
  await storage.init()
  memory = createAgentMemory(
    storage,
    createOpenAICompatibleModel({
      baseURL: 'http://localhost:1/v1',
      modelId: 'test-model',
    }),
  )
})

afterEach(async () => {
  await memory.settled()
  await storage.close()
  await rm(directory, { recursive: true, force: true })
})

async function createTrace(index: number, endedAt: Date | null) {
  const store = await storage.getStore('observability')
  if (!store) throw new Error('Expected observability storage')

  const traceId = `trace-${index}`
  const rootSpanId = `root-${index}`
  const childSpanId = `child-${index}`
  const startedAt = new Date(Date.UTC(2026, 0, 1, 0, 0, index))

  await store.createSpan({
    span: {
      traceId,
      spanId: rootSpanId,
      parentSpanId: null,
      name: `Agent run ${index}`,
      spanType: SpanType.AGENT_RUN,
      isEvent: false,
      startedAt,
      endedAt,
    },
  })
  await store.createSpan({
    span: {
      traceId,
      spanId: childSpanId,
      parentSpanId: rootSpanId,
      name: `Child ${index}`,
      spanType: SpanType.GENERIC,
      isEvent: false,
      startedAt,
      endedAt,
    },
  })

  return { traceId, rootSpanId, childSpanId }
}

describe('observability maintenance with LibSQL', () => {
  it('persists traces and deletes whole completed traces without touching memory', async () => {
    const running = await createTrace(0, null)
    const firstCompleted = await createTrace(
      1,
      new Date(Date.UTC(2026, 0, 1, 0, 0, 11)),
    )
    const secondCompleted = await createTrace(
      2,
      new Date(Date.UTC(2026, 0, 1, 0, 0, 12)),
    )
    const thread = await memory.createThread({
      threadId: 'thread-1',
      resourceId: 'resource-a',
      title: 'Keep this conversation',
    })
    await memory.saveMessages({
      messages: [
        {
          id: 'message-1',
          role: 'user',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          threadId: thread.id,
          resourceId: 'resource-a',
          content: {
            format: 2,
            parts: [{ type: 'text', text: 'Keep this message' }],
          },
        },
      ],
    })

    const store = await storage.getStore('observability')
    if (!store) throw new Error('Expected observability storage')
    const before = await store.listTracesLight({
      pagination: { page: 0, perPage: 10 },
      orderBy: { field: 'startedAt', direction: 'ASC' },
    })
    expect(before.spans.map(span => span.traceId)).toEqual([
      running.traceId,
      firstCompleted.traceId,
      secondCompleted.traceId,
    ])
    expect((await store.getTrace({ traceId: running.traceId }))?.spans).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ spanId: running.childSpanId }),
      ]),
    )

    await expect(pruneObservabilityTraces(storage, 1)).resolves.toBe(2)

    const after = await store.listTracesLight({
      pagination: { page: 0, perPage: 10 },
      orderBy: { field: 'startedAt', direction: 'ASC' },
    })
    expect(after.spans.map(span => span.traceId)).toEqual([running.traceId])
    expect(await store.getTrace({ traceId: running.traceId })).not.toBeNull()
    expect(await store.getTrace({ traceId: firstCompleted.traceId })).toBeNull()
    expect(
      await store.getTrace({ traceId: secondCompleted.traceId }),
    ).toBeNull()

    await expect(
      memory.getThreadById({ threadId: thread.id }),
    ).resolves.toEqual(
      expect.objectContaining({ id: thread.id, title: thread.title }),
    )
    const messages = await memory.recall({
      threadId: thread.id,
      perPage: 10,
      page: 0,
    })
    expect(messages.messages.map(message => message.id)).toContain('message-1')
  })

  it('reads zero-based pages of 100 and skips a running trace across the page boundary', async () => {
    const traces = []
    for (let index = 0; index < 105; index += 1) {
      traces.push(
        await createTrace(
          index,
          index === 100 ? null : new Date(Date.UTC(2026, 0, 1, 0, 1, index)),
        ),
      )
    }
    const store = await storage.getStore('observability')
    if (!store) throw new Error('Expected observability storage')
    const listTracesLight = vi.spyOn(store, 'listTracesLight')

    await expect(pruneObservabilityTraces(storage, 1)).resolves.toBe(104)

    expect(listTracesLight).toHaveBeenNthCalledWith(1, {
      pagination: { page: 0, perPage: 100 },
      orderBy: { field: 'startedAt', direction: 'ASC' },
    })
    expect(listTracesLight).toHaveBeenNthCalledWith(2, {
      pagination: { page: 1, perPage: 100 },
      orderBy: { field: 'startedAt', direction: 'ASC' },
    })
    const after = await store.listTracesLight({
      pagination: { page: 0, perPage: 100 },
      orderBy: { field: 'startedAt', direction: 'ASC' },
    })
    expect(after.spans.map(span => span.traceId)).toEqual([
      traces[100]?.traceId,
    ])
  })
})
