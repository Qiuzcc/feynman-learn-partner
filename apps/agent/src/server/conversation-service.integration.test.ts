import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { LibSQLStore } from '@mastra/libsql'
import { afterEach, describe, expect, it } from 'vitest'

import { ConversationService } from './conversation-service'
import { createAgentMemory } from '../mastra/memory'
import { createOpenAICompatibleModel } from '../mastra/model'

const directories: string[] = []
const SETTINGS = {
  buildRuntimeConfig: async (input: {
    modelEntryId: string
    reasoningLevel?: 'off' | 'standard' | 'deep'
    contextUsageLimit: number | null
  }) => ({
    modelEntryId: input.modelEntryId,
    connectionId: 'connection-a',
    providerId: 'openai',
    providerName: 'OpenAI',
    baseUrl: 'http://localhost:1/v1',
    modelId: 'test-model',
    ...(input.reasoningLevel ? { reasoningLevel: input.reasoningLevel } : {}),
    contextUsageLimit: input.contextUsageLimit,
  }),
  getConversationRuntimeConfig: async () => ({
    modelEntryId: 'model-a',
    connectionId: 'connection-a',
    providerId: 'openai',
    providerName: 'OpenAI',
    baseUrl: 'http://localhost:1/v1',
    modelId: 'test-model',
    contextUsageLimit: 200_000,
  }),
}

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map(directory => rm(directory, { recursive: true, force: true })),
  )
})

describe('ConversationService with real Mastra memory', () => {
  it('round-trips create, list, rename, messages, and delete', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'conversation-service-'))
    directories.push(directory)
    const storage = new LibSQLStore({
      id: 'conversation-service-storage',
      url: `file:${join(directory, 'mastra.db')}`,
    })
    const memory = createAgentMemory(
      storage,
      createOpenAICompatibleModel({
        baseURL: 'http://localhost:1/v1',
        modelId: 'test-model',
      }),
    )
    const service = new ConversationService(memory, SETTINGS)

    const created = await service.create('resource-a')
    await expect(service.list('resource-a')).resolves.toEqual([
      expect.objectContaining({
        id: created.id,
        title: '新会话',
        titleKind: 'none',
      }),
    ])

    const renamed = await service.rename(
      'resource-a',
      created.id,
      'Manual title',
    )
    expect(renamed).toMatchObject({
      title: 'Manual title',
      titleKind: 'manual',
    })
    expect(
      (await memory.getThreadById({ threadId: created.id }))?.metadata,
    ).toEqual({
      titleSource: 'manual',
      titlePinned: true,
      runtimeConfig: await SETTINGS.getConversationRuntimeConfig(),
    })

    await memory.saveMessages({
      messages: [
        {
          id: 'message-user',
          role: 'user',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          threadId: created.id,
          resourceId: 'resource-a',
          content: {
            format: 2,
            parts: [{ type: 'text', text: 'Persisted message' }],
          },
        },
      ],
    })
    await expect(
      service.messages('resource-a', created.id),
    ).resolves.toMatchObject({
      messages: [
        expect.objectContaining({
          id: 'message-user',
          parts: [{ type: 'text', text: 'Persisted message' }],
        }),
      ],
      hasMore: false,
      nextCursor: null,
    })

    await service.delete('resource-a', created.id)
    await expect(service.get('resource-a', created.id)).rejects.toMatchObject({
      status: 404,
    })
    await expect(service.list('resource-a')).resolves.toEqual([])

    await memory.settled()
    await storage.close()
  })

  it('pages through messages with an exclusive cursor', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'conversation-pagination-'))
    directories.push(directory)
    const storage = new LibSQLStore({
      id: 'conversation-pagination-storage',
      url: `file:${join(directory, 'mastra.db')}`,
    })
    const memory = createAgentMemory(
      storage,
      createOpenAICompatibleModel({
        baseURL: 'http://localhost:1/v1',
        modelId: 'test-model',
      }),
    )
    const service = new ConversationService(memory, SETTINGS)

    const created = await service.create('resource-a')
    await memory.saveMessages({
      messages: Array.from({ length: 60 }, (_, index) => ({
        id: `message-${index}`,
        role: 'user' as const,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        threadId: created.id,
        resourceId: 'resource-a',
        content: {
          format: 2 as const,
          parts: [{ type: 'text' as const, text: `Message ${index}` }],
        },
      })),
    })

    const first = await service.messages('resource-a', created.id, {
      limit: 25,
    })
    expect(first.messages.map(item => item.id)).toEqual(
      Array.from({ length: 25 }, (_, index) => `message-${35 + index}`),
    )
    expect(first.hasMore).toBe(true)

    const second = await service.messages('resource-a', created.id, {
      limit: 25,
      before: new Date(first.nextCursor!),
    })
    expect(second.messages.map(item => item.id)).toEqual(
      Array.from({ length: 25 }, (_, index) => `message-${10 + index}`),
    )
    expect(second.hasMore).toBe(true)

    const third = await service.messages('resource-a', created.id, {
      limit: 25,
      before: new Date(second.nextCursor!),
    })
    expect(third.messages.map(item => item.id)).toEqual(
      Array.from({ length: 10 }, (_, index) => `message-${index}`),
    )
    expect(third).toMatchObject({ hasMore: false, nextCursor: null })

    await memory.settled()
    await storage.close()
  })
})
