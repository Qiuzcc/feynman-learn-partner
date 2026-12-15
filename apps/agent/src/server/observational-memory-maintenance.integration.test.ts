import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { LibSQLStore } from '@mastra/libsql'
import type {
  MemoryStorage,
  ObservationalMemoryRecord,
} from '@mastra/core/storage'
import { Memory } from '@mastra/memory'
import type { ObservationalMemory } from '@mastra/memory/processors'
import { MockLanguageModelV4 } from 'ai/test'
import type { UIMessage } from 'ai'
import { afterEach, describe, expect, it } from 'vitest'

import { ConversationService } from './conversation-service'
import { replaceLatestUserMessage } from './latest-user-edit'

const RESOURCE_ID = 'resource-a'
const RUNTIME_CONFIG = {
  modelEntryId: 'model-a',
  connectionId: 'connection-a',
  providerId: 'custom',
  providerName: 'Custom',
  baseUrl: 'https://example.com/v1',
  modelId: 'mock-model',
  contextUsageLimit: 200_000,
}
const SETTINGS = {
  getConversationRuntimeConfig: async () => RUNTIME_CONFIG,
  buildRuntimeConfig: async () => RUNTIME_CONFIG,
}
const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map(directory => rm(directory, { recursive: true, force: true })),
  )
})

function dbMessage(
  id: string,
  role: 'user' | 'assistant',
  second: number,
  threadId = 'thread-a',
) {
  return {
    id,
    role,
    createdAt: new Date(`2026-01-01T00:00:0${second}.000Z`),
    threadId,
    resourceId: RESOURCE_ID,
    content: {
      format: 2 as const,
      parts: [{ type: 'text' as const, text: id }],
    },
  }
}

async function installFakeOm(memory: Memory, failOnCall?: number) {
  const store = await (
    memory as unknown as {
      getMemoryStore(): Promise<MemoryStorage>
    }
  ).getMemoryStore()
  let calls = 0
  const om = {
    getRecord: (threadId: string, resourceId = RESOURCE_ID) =>
      store.getObservationalMemory(threadId, resourceId),
    clear: (threadId: string, resourceId = RESOURCE_ID) =>
      store.clearObservationalMemory(threadId, resourceId),
    observe: async ({
      threadId,
      resourceId,
      messages,
    }: {
      threadId: string
      resourceId?: string
      messages: ReturnType<typeof dbMessage>[]
    }) => {
      calls += 1
      if (failOnCall === calls) throw new Error('observer failed')
      const existing = await store.getObservationalMemory(
        threadId,
        resourceId ?? RESOURCE_ID,
      )
      const now = new Date()
      const record: ObservationalMemoryRecord = {
        id: existing?.id ?? crypto.randomUUID(),
        scope: 'thread',
        threadId,
        resourceId: resourceId ?? RESOURCE_ID,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        lastObservedAt: messages.at(-1)?.createdAt ?? now,
        originType: 'initial',
        generationCount: existing?.generationCount ?? 0,
        supersededBy: null,
        activeObservations: 'Observed conversation facts.',
        observedMessageIds: messages.map(message => message.id),
        totalTokensObserved: 10,
        observationTokenCount: 5,
        pendingMessageTokens: 0,
        isReflecting: false,
        isObserving: false,
        isBufferingObservation: false,
        isBufferingReflection: false,
        lastBufferedAtTokens: 0,
        lastBufferedAtTime: null,
        config: {},
      }
      await store.insertObservationalMemoryRecord(record)
      return { observed: true, reflected: false, record }
    },
    getStorage: () => store,
  }
  Object.defineProperty(memory, 'omEngine', {
    configurable: true,
    value: Promise.resolve(om as unknown as ObservationalMemory),
  })
  return om
}

async function createMemory(failOnCall?: number) {
  const directory = await mkdtemp(join(tmpdir(), 'om-maintenance-'))
  directories.push(directory)
  const storage = new LibSQLStore({
    id: 'om-maintenance-storage',
    url: `file:${join(directory, 'mastra.db')}`,
  })
  const memory = new Memory({
    storage,
    options: {
      observationalMemory: {
        model: new MockLanguageModelV4(),
        observation: { messageTokens: 1, bufferTokens: false },
        reflection: { observationTokens: 100_000 },
      },
    },
  })
  const om = await installFakeOm(memory, failOnCall)
  return { memory, storage, om }
}

async function seed(
  memory: Memory,
  om: Awaited<ReturnType<typeof installFakeOm>>,
  messages: ReturnType<typeof dbMessage>[],
) {
  await memory.createThread({
    threadId: 'thread-a',
    resourceId: RESOURCE_ID,
    metadata: { runtimeConfig: RUNTIME_CONFIG },
  })
  await memory.saveMessages({ messages })
  await om.observe({
    threadId: 'thread-a',
    resourceId: RESOURCE_ID,
    messages,
  })
}

function editedMessage(id = 'new-u2'): UIMessage {
  return {
    id,
    role: 'user',
    parts: [{ type: 'text', text: 'Edited question' }],
  }
}

describe('observational memory maintenance with LibSQL', () => {
  it('rebuilds OM from retained messages after replacing the latest user tail', async () => {
    const { memory, storage, om } = await createMemory()
    const messages = [
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
      dbMessage('u2', 'user', 2),
      dbMessage('a2', 'assistant', 3),
    ]
    await seed(memory, om, messages)

    await replaceLatestUserMessage({
      memory,
      resourceId: RESOURCE_ID,
      threadId: 'thread-a',
      replaceFromMessageId: 'u2',
      newMessage: editedMessage(),
    })

    const record = await om.getRecord('thread-a', RESOURCE_ID)
    expect(record?.observedMessageIds).toEqual(
      expect.arrayContaining(['u1', 'a1']),
    )
    expect(record?.observedMessageIds).not.toContain('u2')
    expect(record?.observedMessageIds).not.toContain('a2')
    const { messages: retained } = await memory.recall({
      threadId: 'thread-a',
      perPage: false,
      orderBy: { field: 'createdAt', direction: 'ASC' },
    })
    expect(retained.map(message => message.id)).toEqual(['u1', 'a1', 'new-u2'])

    await memory.settled()
    await storage.close()
  })

  it('clears OM without rebuilding when the retained prefix is empty', async () => {
    const { memory, storage, om } = await createMemory()
    await seed(memory, om, [
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
    ])

    await replaceLatestUserMessage({
      memory,
      resourceId: RESOURCE_ID,
      threadId: 'thread-a',
      replaceFromMessageId: 'u1',
      newMessage: editedMessage('new-u1'),
    })

    expect(await om.getRecord('thread-a', RESOURCE_ID)).toBeNull()

    await memory.settled()
    await storage.close()
  })

  it('rebuilds forked OM from the cloned prefix only', async () => {
    const { memory, storage, om } = await createMemory()
    await seed(memory, om, [
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
      dbMessage('u2', 'user', 2),
      dbMessage('a2', 'assistant', 3),
    ])
    const service = new ConversationService(memory, SETTINGS)

    const fork = await service.fork(RESOURCE_ID, 'thread-a', 'a1')

    expect(fork.messages).toHaveLength(2)
    const record = await om.getRecord(fork.conversation.id, RESOURCE_ID)
    expect(record?.observedMessageIds).toEqual(
      expect.arrayContaining(fork.messages.map(message => message.id)),
    )
    expect(record?.observedMessageIds).not.toContain('u2')
    expect(record?.observedMessageIds).not.toContain('a2')

    await memory.settled()
    await storage.close()
  })

  it('deletes the forked thread when cloned OM rebuilding fails', async () => {
    const { memory, storage, om } = await createMemory(2)
    await seed(memory, om, [
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
      dbMessage('u2', 'user', 2),
      dbMessage('a2', 'assistant', 3),
    ])
    const service = new ConversationService(memory, SETTINGS)

    await expect(
      service.fork(RESOURCE_ID, 'thread-a', 'a1'),
    ).rejects.toMatchObject({
      status: 500,
      code: 'OM_REBUILD_FAILED',
    })

    const { threads } = await memory.listThreads({
      filter: { resourceId: RESOURCE_ID },
      perPage: false,
    })
    expect(threads.map(thread => thread.id)).toEqual(['thread-a'])

    await memory.settled()
    await storage.close()
  })
})
