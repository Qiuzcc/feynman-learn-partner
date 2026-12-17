import { RequestContext } from '@mastra/core/request-context'
import { describe, expect, it, vi } from 'vitest'

import { ContextService, ContextUnavailableError } from './context-service'
import { ConversationNotFoundError } from '../conversation/conversation-service'
import type { ContextOmEngine, ContextOmStatus } from './context-service'

const RESOURCE_ID = 'resource-a'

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

function memoryWith(engine: ContextOmEngine | null, resourceId = RESOURCE_ID) {
  return {
    getThreadById: vi.fn(async ({ threadId }: { threadId: string }) => ({
      id: threadId,
      resourceId,
    })),
    omEngine: Promise.resolve(engine),
  }
}

describe('ContextService', () => {
  it('maps observational memory status to the usage payload', async () => {
    const engine: ContextOmEngine = {
      getStatus: vi.fn(async () => status()),
      observe: vi.fn(),
    }
    const service = new ContextService(memoryWith(engine))

    await expect(service.usage(RESOURCE_ID, 'thread-a')).resolves.toEqual({
      enabled: true,
      messageTokens: 3420,
      messageThreshold: 6000,
      observationTokens: 120,
      observationThreshold: 40000,
      isCompacting: false,
      canCompact: true,
      lastObservedAt: '2026-12-10T10:00:00.000Z',
      generationCount: 2,
    })
  })

  it('reports an empty thread as zero usage that cannot be compacted', async () => {
    const engine: ContextOmEngine = {
      getStatus: vi.fn(async () =>
        status({
          pendingTokens: 0,
          record: {
            observationTokenCount: 0,
            isObserving: false,
            isReflecting: false,
            generationCount: 0,
          },
        }),
      ),
      observe: vi.fn(),
    }
    const service = new ContextService(memoryWith(engine))

    const usage = await service.usage(RESOURCE_ID, 'thread-a')

    expect(usage.messageTokens).toBe(0)
    expect(usage.canCompact).toBe(false)
    expect(usage.lastObservedAt).toBeNull()
  })

  it('rejects a thread owned by another resource', async () => {
    const service = new ContextService(
      memoryWith({ getStatus: vi.fn(), observe: vi.fn() }, 'other'),
    )

    await expect(service.usage(RESOURCE_ID, 'thread-a')).rejects.toBeInstanceOf(
      ConversationNotFoundError,
    )
  })

  it('rejects when observational memory is not configured', async () => {
    const service = new ContextService(memoryWith(null))

    await expect(service.usage(RESOURCE_ID, 'thread-a')).rejects.toBeInstanceOf(
      ContextUnavailableError,
    )
  })

  it('forces an observation and returns the refreshed usage', async () => {
    const getStatus = vi.fn().mockResolvedValue(status({ pendingTokens: 800 }))
    const observe = vi.fn(async () => ({ observed: true, reflected: false }))
    const service = new ContextService(memoryWith({ getStatus, observe }))
    const requestContext = new RequestContext()
    requestContext.set('runtime-config', { connectionId: 'connection-a' })

    await expect(
      service.compact(RESOURCE_ID, 'thread-a', requestContext),
    ).resolves.toEqual({
      usage: expect.objectContaining({ messageTokens: 800, canCompact: true }),
      observed: true,
      reflected: false,
    })
    expect(observe).toHaveBeenCalledWith({
      threadId: 'thread-a',
      resourceId: RESOURCE_ID,
      force: true,
      requestContext,
    })
  })
})
