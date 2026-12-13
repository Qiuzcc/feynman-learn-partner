import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { MemoryConfigInternal } from '@mastra/core/memory'
import { LibSQLStore } from '@mastra/libsql'
import { afterEach, describe, expect, it } from 'vitest'

import type { ConversationRuntimeConfig } from '../server/settings-types'
import { createAgentMemory } from './memory'
import { resolveRuntimeModel, toMemoryOptions } from './model-registry'
import { createOpenAICompatibleModel } from './model'

const testModel = () =>
  createOpenAICompatibleModel({
    baseURL: 'http://localhost:1/v1',
    modelId: 'test-model',
  })

const temporaryDirectories: string[] = []

async function temporaryDatabaseUrl(name: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'mastra-memory-'))
  temporaryDirectories.push(directory)
  return `file:${join(directory, `${name}.db`)}`
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map(directory => rm(directory, { recursive: true, force: true })),
  )
})

describe('persistent memory', () => {
  it('keeps a thread after storage and memory are recreated', async () => {
    const url = await temporaryDatabaseUrl('persisted')
    const firstStorage = new LibSQLStore({ id: 'first-storage', url })
    const firstMemory = createAgentMemory(firstStorage, testModel())

    await firstMemory.createThread({
      threadId: 'persisted-thread',
      resourceId: 'resource-a',
      title: 'Persistent conversation',
    })
    await firstMemory.settled()
    await firstStorage.close()

    const secondStorage = new LibSQLStore({ id: 'second-storage', url })
    const secondMemory = createAgentMemory(secondStorage, testModel())

    await expect(
      secondMemory.getThreadById({ threadId: 'persisted-thread' }),
    ).resolves.toMatchObject({
      id: 'persisted-thread',
      resourceId: 'resource-a',
      title: 'Persistent conversation',
    })

    await secondMemory.settled()
    await secondStorage.close()
  })

  it('does not leak a thread into a different database', async () => {
    const firstStorage = new LibSQLStore({
      id: 'first-storage',
      url: await temporaryDatabaseUrl('first'),
    })
    const firstMemory = createAgentMemory(firstStorage, testModel())
    await firstMemory.createThread({
      threadId: 'isolated-thread',
      resourceId: 'resource-a',
    })
    await firstMemory.settled()
    await firstStorage.close()

    const secondStorage = new LibSQLStore({
      id: 'second-storage',
      url: await temporaryDatabaseUrl('second'),
    })
    const secondMemory = createAgentMemory(secondStorage, testModel())

    await expect(
      secondMemory.getThreadById({ threadId: 'isolated-thread' }),
    ).resolves.toBeNull()

    await secondMemory.settled()
    await secondStorage.close()
  })
})

describe('memory configuration', () => {
  it('configures built-in title generation with the runtime model', async () => {
    const storage = new LibSQLStore({
      id: 'title-configuration-storage',
      url: ':memory:',
    })
    const memory = createAgentMemory(storage, resolveRuntimeModel)

    expect(memory.getMergedThreadConfig().generateTitle).toMatchObject({
      model: resolveRuntimeModel,
      minMessages: 2,
      emitEvent: true,
      instructions: expect.any(String),
    })

    await memory.settled()
    await storage.close()
  })

  it('retains recent history and resource-scoped working memory only', async () => {
    const storage = new LibSQLStore({
      id: 'configuration-storage',
      url: ':memory:',
    })
    const memory = createAgentMemory(storage, testModel())
    const config = memory.getMergedThreadConfig()

    expect(config.lastMessages).toBe(20)
    expect(config.workingMemory).toMatchObject({
      enabled: true,
      scope: 'resource',
      template: expect.stringContaining('User Profile'),
    })
    expect(config.semanticRecall).toBe(false)

    const om = await memory.omEngine
    expect(om).not.toBeNull()
    expect(om?.getObservationConfig().messageTokens).toBe(128_000)

    await memory.settled()
    await storage.close()
  })

  it('uses the runtime model resolver and accepts a per-run threshold override', async () => {
    const storage = new LibSQLStore({
      id: 'runtime-configuration-storage',
      url: ':memory:',
    })
    const memory = createAgentMemory(storage, resolveRuntimeModel)
    const runtimeConfig: ConversationRuntimeConfig = {
      modelEntryId: 'model-a',
      connectionId: 'connection-a',
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      modelId: 'deepseek-chat',
      contextUsageLimit: 1_024_000,
    }

    const defaults = memory.getMergedThreadConfig()
    expect(defaults.observationalMemory).toMatchObject({
      model: resolveRuntimeModel,
    })

    const runConfig = memory.getMergedThreadConfig(
      toMemoryOptions(runtimeConfig) as MemoryConfigInternal,
    )
    expect(runConfig.observationalMemory).toMatchObject({
      observation: { messageTokens: 1_024_000 },
    })
    expect(defaults.observationalMemory).toMatchObject({
      observation: { messageTokens: 128_000 },
    })

    await memory.settled()
    await storage.close()
  })
})

describe('thread title state', () => {
  it('marks title-only updates as generated and clears the preview', async () => {
    const storage = new LibSQLStore({
      id: 'generated-title-storage',
      url: ':memory:',
    })
    const memory = createAgentMemory(storage, testModel())
    await memory.createThread({
      threadId: 'generated-title-thread',
      resourceId: 'resource-a',
      title: '',
      metadata: {
        titleSource: 'auto',
        fallbackTitle: 'Preview title',
        runtimeConfig: { connectionId: 'connection-a' },
      },
    })

    const updated = await memory.updateThread({
      id: 'generated-title-thread',
      title: 'Generated title',
    })

    expect(updated).toMatchObject({
      title: 'Generated title',
      metadata: {
        titleSource: 'generated',
        titlePinned: false,
        runtimeConfig: { connectionId: 'connection-a' },
      },
    })
    expect(updated.metadata?.fallbackTitle).toBeUndefined()
    const persisted = await memory.getThreadById({
      threadId: 'generated-title-thread',
    })
    expect(persisted?.metadata).not.toHaveProperty('fallbackTitle')

    await memory.settled()
    await storage.close()
  })

  it('allows a generated title to overwrite and unpin a manual title', async () => {
    const storage = new LibSQLStore({
      id: 'late-generated-title-storage',
      url: ':memory:',
    })
    const memory = createAgentMemory(storage, testModel())
    await memory.createThread({
      threadId: 'late-generated-title-thread',
      resourceId: 'resource-a',
      title: 'Manual title',
      metadata: { titleSource: 'manual', titlePinned: true },
    })

    const updated = await memory.updateThread({
      id: 'late-generated-title-thread',
      title: 'Late generated title',
    })

    expect(updated).toMatchObject({
      title: 'Late generated title',
      metadata: { titleSource: 'generated', titlePinned: false },
    })

    await memory.settled()
    await storage.close()
  })

  it('preserves manual metadata supplied by a rename update', async () => {
    const storage = new LibSQLStore({
      id: 'manual-title-storage',
      url: ':memory:',
    })
    const memory = createAgentMemory(storage, testModel())
    await memory.createThread({
      threadId: 'manual-title-thread',
      resourceId: 'resource-a',
      title: '',
      metadata: { titleSource: 'auto', fallbackTitle: 'Preview title' },
    })

    const updated = await memory.updateThread({
      id: 'manual-title-thread',
      title: 'Manual title',
      metadata: { titleSource: 'manual', titlePinned: true },
    })

    expect(updated).toMatchObject({
      title: 'Manual title',
      metadata: { titleSource: 'manual', titlePinned: true },
    })

    await memory.settled()
    await storage.close()
  })
})
