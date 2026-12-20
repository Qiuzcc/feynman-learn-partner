import type { MemoryConfigInternal } from '@mastra/core/memory'
import { noopObserve } from '@mastra/core/tools'
import { InMemoryStore } from '@mastra/core/storage'
import { describe, expect, it } from 'vitest'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import { chatProfilePatchSchema, parseProfile } from './profile'
import { createAgentMemory } from './memory'
import { resolveRuntimeModel, toMemoryOptions } from '../models/model-registry'
import { createOpenAICompatibleModel } from '../models/model'

const testModel = () =>
  createOpenAICompatibleModel({
    baseURL: 'http://localhost:1/v1',
    modelId: 'test-model',
  })

describe('memory configuration', () => {
  it('configures built-in title generation with the runtime model', async () => {
    const storage = new InMemoryStore({
      id: 'title-configuration-storage',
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
    const storage = new InMemoryStore({
      id: 'configuration-storage',
    })
    const memory = createAgentMemory(storage, testModel())
    const config = memory.getMergedThreadConfig()

    expect(config.lastMessages).toBe(20)
    expect(config.workingMemory).toMatchObject({
      enabled: true,
      scope: 'resource',
    })
    expect(config.semanticRecall).toBe(false)

    const om = await memory.omEngine
    expect(om).not.toBeNull()
    expect(om?.getObservationConfig().messageTokens).toBe(128_000)

    await memory.settled()
    await storage.close()
  })

  it('uses the runtime model resolver and accepts a per-run threshold override', async () => {
    const storage = new InMemoryStore({
      id: 'runtime-configuration-storage',
    })
    const memory = createAgentMemory(storage, resolveRuntimeModel)
    const runtimeConfig: ConversationRuntimeConfig = {
      modelEntryId: 'model-a',
      connectionId: 'connection-a',
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      modelId: 'deepseek-chat',
      contextUsageLimit: 1_000_000,
    }

    const defaults = memory.getMergedThreadConfig()
    expect(defaults.observationalMemory).toMatchObject({
      model: resolveRuntimeModel,
    })

    const runConfig = memory.getMergedThreadConfig(
      toMemoryOptions(runtimeConfig) as MemoryConfigInternal,
    )
    expect(runConfig.observationalMemory).toMatchObject({
      observation: { messageTokens: 800_000 },
    })
    expect(defaults.observationalMemory).toMatchObject({
      observation: { messageTokens: 128_000 },
    })

    await memory.settled()
    await storage.close()
  })
})

describe('用户级工作记忆', () => {
  const prior = {
    doc: {
      title: '网络',
      summary: '能解释端口号的作用',
      reportId: 'report',
      completedAt: '2026-12-20T00:00:00Z',
    },
  }

  it('拒绝聊天修改复述摘要', () =>
    expect(
      chatProfilePatchSchema.safeParse({ learningProgress: {} }).success,
    ).toBe(false))

  it('解析用户资料和只读摘要，拒绝损坏的内容', () => {
    expect(parseProfile()).toEqual({})
    expect(parseProfile(null)).toEqual({})
    expect(parseProfile('')).toEqual({})
    const profile = {
      name: '小林',
      preferences: ['图解'],
      learningProgress: prior,
    }
    expect(parseProfile(JSON.stringify(profile))).toEqual(profile)
    expect(() => parseProfile('{"learningTopics":"TCP"}')).toThrow()
    expect(() => parseProfile('{"learningProgress":{"doc":{}}}')).toThrow()
  })

  async function afterToolPatch() {
    const storage = new InMemoryStore({ id: 'profile-storage' })
    const memory = createAgentMemory(storage, testModel())
    const scope = { resourceId: 'student', threadId: 'thread' }
    try {
      await memory.createThread(scope)
      await memory.updateWorkingMemory({
        ...scope,
        workingMemory: JSON.stringify({
          name: '小林',
          learningTopics: ['IP', 'UDP'],
          learningProgress: prior,
        }),
      })
      const tool = memory.listTools().updateWorkingMemory!
      const context = {
        observe: noopObserve,
        memory,
        agent: {
          ...scope,
          agentId: 'assistant',
          toolCallId: 'patch',
          messages: [],
          suspend: async () => {},
        },
      }
      const result = await tool.execute!(
        { memory: { learningTopics: ['TCP'] } },
        context,
      )
      expect(result).toMatchObject({ success: true })
      const rejected = await tool.execute!(
        { memory: { name: 'changed', learningProgress: {} } },
        context,
      )
      expect(rejected).toMatchObject({ error: true })
      expect(JSON.stringify(rejected)).not.toContain('changed')
      expect(await memory.getSystemMessage(scope)).toContain(prior.doc.summary)
      return JSON.parse((await memory.getWorkingMemory(scope))!)
    } finally {
      await memory.settled()
      await storage.close()
    }
  }

  it('只改主题仍保留姓名与摘要，数组整体替换', async () => {
    expect(await afterToolPatch()).toMatchObject({
      name: '小林',
      learningTopics: ['TCP'],
      learningProgress: prior,
    })
  })
})

describe('thread title state', () => {
  it('marks title-only updates as generated and clears the preview', async () => {
    const storage = new InMemoryStore({
      id: 'generated-title-storage',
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
    await memory.settled()
    await storage.close()
  })

  it('allows a generated title to overwrite and unpin a manual title', async () => {
    const storage = new InMemoryStore({
      id: 'late-generated-title-storage',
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
    const storage = new InMemoryStore({
      id: 'manual-title-storage',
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
