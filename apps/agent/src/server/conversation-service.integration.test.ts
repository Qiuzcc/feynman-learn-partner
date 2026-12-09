import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { LibSQLStore } from '@mastra/libsql'
import { afterEach, describe, expect, it } from 'vitest'

import { ConversationService } from './conversation-service'
import { createAgentMemory } from '../mastra/memory'
import { createOpenAICompatibleModel } from '../mastra/model'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(directory =>
      rm(directory, { recursive: true, force: true }),
    ),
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
    const service = new ConversationService(memory)

    const created = await service.create('resource-a')
    await expect(service.list('resource-a')).resolves.toEqual([
      expect.objectContaining({ id: created.id, title: '新会话' }),
    ])

    const renamed = await service.rename('resource-a', created.id, 'Manual title')
    expect(renamed.title).toBe('Manual title')
    expect(
      (await memory.getThreadById({ threadId: created.id }))?.metadata,
    ).toEqual({ titleSource: 'manual' })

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
    await expect(service.messages('resource-a', created.id)).resolves.toEqual([
      expect.objectContaining({
        id: 'message-user',
        parts: [{ type: 'text', text: 'Persisted message' }],
      }),
    ])

    await service.delete('resource-a', created.id)
    await expect(service.get('resource-a', created.id)).rejects.toMatchObject({
      status: 404,
    })
    await expect(service.list('resource-a')).resolves.toEqual([])

    await memory.settled()
    await storage.close()
  })
})
