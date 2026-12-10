import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'

import type {
  ContextMemory,
  ContextOmEngine,
  ContextOmStatus,
} from './context-service'
import { createContextRoutes } from './context-routes'

const RESOURCE_ID = 'resource-a'
const THREAD_ID = 'thread-a'

function status(overrides: Partial<ContextOmStatus> = {}): ContextOmStatus {
  return {
    pendingTokens: 3420,
    threshold: 6000,
    effectiveObservationTokensThreshold: 40000,
    record: {
      observationTokenCount: 120,
      isObserving: false,
      isReflecting: false,
      lastObservedAt: new Date('2026-12-10T10:00:00.000Z'),
      generationCount: 2,
    },
    ...overrides,
  }
}

function memoryWith(
  engine: ContextOmEngine | null,
  thread: { id: string; resourceId: string } | null = {
    id: THREAD_ID,
    resourceId: RESOURCE_ID,
  },
): ContextMemory {
  return {
    getThreadById: vi.fn(async () => thread),
    omEngine: Promise.resolve(engine),
  }
}

function createApp(memory: ContextMemory) {
  const app = new Hono()
  for (const route of createContextRoutes(async () => memory)) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
  return app
}

async function json(response: Response): Promise<unknown> {
  return response.json()
}

describe('context routes', () => {
  it('returns context usage for an owned thread', async () => {
    const engine: ContextOmEngine = {
      getStatus: vi.fn(async () => status()),
      observe: vi.fn(),
    }
    const app = createApp(memoryWith(engine))

    const response = await app.request(
      `/context/usage?resourceId=${RESOURCE_ID}&threadId=${THREAD_ID}`,
    )

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      usage: expect.objectContaining({
        messageTokens: 3420,
        messageThreshold: 6000,
      }),
    })
  })

  it('rejects a usage request without a resourceId', async () => {
    const app = createApp(memoryWith({ getStatus: vi.fn(), observe: vi.fn() }))

    const response = await app.request(`/context/usage?threadId=${THREAD_ID}`)

    expect(response.status).toBe(400)
    expect(await json(response)).toEqual({ error: 'resourceId is required' })
  })

  it('returns 404 for a thread that does not exist', async () => {
    const app = createApp(
      memoryWith({ getStatus: vi.fn(), observe: vi.fn() }, null),
    )

    const response = await app.request(
      `/context/usage?resourceId=${RESOURCE_ID}&threadId=missing`,
    )

    expect(response.status).toBe(404)
    expect(await json(response)).toEqual({ error: 'Conversation not found' })
  })

  it('returns 503 when observational memory is not configured', async () => {
    const app = createApp(memoryWith(null))

    const response = await app.request(
      `/context/usage?resourceId=${RESOURCE_ID}&threadId=${THREAD_ID}`,
    )

    expect(response.status).toBe(503)
    expect(await json(response)).toEqual({
      error: 'Observational memory is not configured',
    })
  })

  it('forces an observation and returns the refreshed usage', async () => {
    const observe = vi.fn(async () => ({ observed: true, reflected: false }))
    const engine: ContextOmEngine = {
      getStatus: vi.fn(async () => status({ pendingTokens: 800 })),
      observe,
    }
    const app = createApp(memoryWith(engine))

    const response = await app.request('/context/compact', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID, threadId: THREAD_ID }),
    })

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      usage: expect.objectContaining({ messageTokens: 800 }),
      observed: true,
      reflected: false,
    })
    expect(observe).toHaveBeenCalledWith({
      threadId: THREAD_ID,
      resourceId: RESOURCE_ID,
      force: true,
    })
  })

  it('surfaces a failing observation as a 500', async () => {
    const engine: ContextOmEngine = {
      getStatus: vi.fn(async () => status()),
      observe: vi.fn(async () => {
        throw new Error('observer failed')
      }),
    }
    const app = createApp(memoryWith(engine))

    const response = await app.request('/context/compact', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID, threadId: THREAD_ID }),
    })

    expect(response.status).toBe(500)
    expect(await json(response)).toEqual({ error: 'Internal server error' })
  })
})
