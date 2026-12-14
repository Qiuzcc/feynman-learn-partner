import { Hono } from 'hono'
import { RequestContext } from '@mastra/core/request-context'
import { describe, expect, it, vi } from 'vitest'

import type { SettingsService } from './settings-service'

import type {
  ContextMemory,
  ContextOmEngine,
  ContextOmStatus,
} from './context-service'
import { createContextRoutes } from './context-routes'
import { acquireThreadMutation } from './thread-mutation-guard'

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
  thread: {
    id: string
    resourceId: string
    metadata?: Record<string, unknown>
  } | null = {
    id: THREAD_ID,
    resourceId: RESOURCE_ID,
    metadata: {
      runtimeConfig: {
        connectionId: 'connection-a',
        providerId: 'custom',
        providerName: 'Custom',
        baseUrl: 'https://example.com/v1',
        modelId: 'custom-model',
        contextUsageLimit: 200_000,
      },
    },
  },
): ContextMemory {
  return {
    getThreadById: vi.fn(async () => thread),
    omEngine: Promise.resolve(engine),
  }
}

function createApp(memory: ContextMemory, settings?: SettingsService) {
  const app = new Hono()
  const resolvedSettings =
    settings ??
    ({
      getConnectionApiKey: vi.fn(async () => 'current-secret'),
    } as unknown as SettingsService)
  for (const route of createContextRoutes(
    async () => memory,
    resolvedSettings,
  )) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
  return app
}

async function json(response: Response): Promise<unknown> {
  return response.json()
}

function expectThreadUnlocked() {
  const release = acquireThreadMutation(THREAD_ID)
  release()
}

describe('context routes', () => {
  it('does not register the legacy usage endpoint', async () => {
    const app = createApp(memoryWith(null))

    const response = await app.request(
      `/context/usage?resourceId=${RESOURCE_ID}&threadId=${THREAD_ID}`,
    )

    expect(response.status).toBe(404)
  })

  it('passes the runtime request context to manual compaction', async () => {
    const observe = vi.fn(async () => ({ observed: true, reflected: false }))
    const memory = {
      getThreadById: vi.fn(async () => ({
        id: THREAD_ID,
        resourceId: RESOURCE_ID,
        metadata: {
          runtimeConfig: {
            connectionId: 'connection-a',
            providerId: 'custom',
            providerName: 'Custom',
            baseUrl: 'https://example.com/v1',
            modelId: 'custom-model',
            contextUsageLimit: 200_000,
          },
        },
      })),
      omEngine: Promise.resolve({
        getStatus: vi.fn(async () => status({ pendingTokens: 800 })),
        observe,
      }),
    } as unknown as ContextMemory
    const settings = {
      getConnectionApiKey: vi.fn(async () => 'current-secret'),
    } as unknown as SettingsService
    const app = createApp(memory, settings)

    const response = await app.request('/context/compact', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID, threadId: THREAD_ID }),
    })

    expect(response.status).toBe(200)
    expect(observe).toHaveBeenCalledWith(
      expect.objectContaining({ requestContext: expect.any(RequestContext) }),
    )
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
      requestContext: expect.any(RequestContext),
    })
  })

  it('returns 409 when a thread mutation is already running', async () => {
    const engine: ContextOmEngine = {
      getStatus: vi.fn(async () => status()),
      observe: vi.fn(async () => ({ observed: true, reflected: false })),
    }
    const app = createApp(memoryWith(engine))
    const release = acquireThreadMutation(THREAD_ID)
    try {
      const response = await app.request('/context/compact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId: RESOURCE_ID, threadId: THREAD_ID }),
      })

      expect(response.status).toBe(409)
      expect(await json(response)).toMatchObject({
        code: 'THREAD_MUTATION_IN_PROGRESS',
      })
      expect(engine.observe).not.toHaveBeenCalled()
    } finally {
      release()
    }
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
    expectThreadUnlocked()
  })
})
