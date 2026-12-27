import type { MemoryConfigInternal } from '@mastra/core/memory'
import { noopObserve } from '@mastra/core/tools'
import { InMemoryStore } from '@mastra/core/storage'
import { describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test'
import { createPersonalAssistant } from '../agents/personal-assistant'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import { chatProfilePatchSchema, parseProfile } from './profile'
import { createAgentMemory, syncObservationThreshold } from './memory'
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

describe('会话自动观察阈值', () => {
  it.each([
    [null, 128_000],
    [128_000, 102_400],
    [200_000, 160_000],
    [200_001, 160_000],
    [400_000, 320_000],
    [1_000_000, 800_000],
  ] as const)(
    '预算 %s 对应阈值 %i，重复同步不写入',
    async (limit, threshold) => {
      const storage = new InMemoryStore({ id: 'threshold' })
      const memory = createAgentMemory(storage, resolveRuntimeModel)
      const update = vi.spyOn(memory, 'updateObservationalMemoryConfig')
      try {
        await syncObservationThreshold(memory, 'a', 'user', limit)
        await syncObservationThreshold(memory, 'a', 'user', limit)
        const engine = await memory.omEngine
        expect.assert(engine)
        const status = await engine.getStatus({
          threadId: 'a',
          resourceId: 'user',
        })
        expect(status.threshold).toBe(threshold)
        expect(status.effectiveObservationTokensThreshold).toBe(40_000)
        expect(update).toHaveBeenCalledTimes(limit === null ? 0 : 1)
      } finally {
        await storage.close()
      }
    },
  )

  it('并发会话隔离，反思换代继承阈值，恢复默认保留观察内容与游标', async () => {
    const storage = new InMemoryStore({ id: 'threshold-isolation' })
    const memory = createAgentMemory(storage, resolveRuntimeModel)
    try {
      const engine = await memory.omEngine
      expect.assert(engine)
      const status = (threadId: string) =>
        engine.getStatus({ threadId, resourceId: 'user' })
      await Promise.all([
        syncObservationThreshold(memory, 'a', 'user', 200_000),
        syncObservationThreshold(memory, 'b', 'user', 400_000),
      ])
      const before = await status('a')
      expect(before.threshold).toBe(160_000)
      const store = engine.getStorage()
      const lastObservedAt = new Date()
      await store.updateActiveObservations({
        id: before.record.id,
        observations: 'original notes',
        tokenCount: 4,
        lastObservedAt,
        observedMessageIds: ['m'],
      })
      const reflected = await store.createReflectionGeneration({
        currentRecord: (await status('a')).record,
        reflection: 'summary',
        tokenCount: 2,
      })
      expect(reflected.generationCount).toBe(1)
      expect((await status('a')).threshold).toBe(160_000)
      await syncObservationThreshold(memory, 'a', 'user', null)
      const a = await status('a')
      const b = await status('b')
      expect([a.threshold, b.threshold]).toEqual([128_000, 320_000])
      expect(a.record).toMatchObject({
        id: reflected.id,
        activeObservations: 'summary',
        lastObservedAt,
      })
    } finally {
      await storage.close()
    }
  })

  it.each([
    [null, 128_000, 1],
    [200_000, 160_000, 0],
  ] as const)('预算 %s 下处理约 140K 历史', async (limit, threshold, calls) => {
    const storage = new InMemoryStore({ id: 'observation-stream' })
    const finish = {
      finishReason: { unified: 'stop', raw: 'stop' } as const,
      usage: {
        inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 10, text: 10, reasoning: 0 },
      },
    }
    const streamingModel = (delta: string) =>
      new MockLanguageModelV4({
        doStream: {
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta },
            { type: 'text-end', id: '1' },
            { type: 'finish', ...finish },
          ]),
        },
      })
    const observer = streamingModel(
      '<observations>\nDate: 2026-12-26\n* User said hello.\n</observations>',
    )
    const model = streamingModel('hi')
    const memory = createAgentMemory(storage, observer)
    const agent = createPersonalAssistant({
      memory,
      model,
      getSearchClient: async () => null,
    })
    const ids = { threadId: 'thread', resourceId: 'user' }
    try {
      await memory.createThread({ ...ids, title: 'Test' })
      await memory.saveMessages({
        messages: Array.from({ length: 14 }, (_, i) => ({
          ...ids,
          id: String(i),
          createdAt: new Date(1700000000000 + i * 1000),
          role: i % 2 ? 'assistant' : 'user',
          content: {
            format: 2,
            parts: [{ type: 'text', text: 'hello '.repeat(10000) }],
          },
        })),
      })
      await syncObservationThreshold(
        memory,
        ids.threadId,
        ids.resourceId,
        limit,
      )
      const engine = await memory.omEngine
      expect.assert(engine)
      const status = await engine.getStatus(ids)
      expect(status.pendingTokens).toBeGreaterThanOrEqual(128_000)
      expect(status.pendingTokens).toBeLessThan(160_000)
      const response = await agent.stream('Hi', {
        memory: { thread: ids.threadId, resource: ids.resourceId },
      })
      await response.consumeStream()
      await memory.settled(ids)
      expect(model.doStreamCalls).toHaveLength(1)
      expect.soft(status.threshold).toBe(threshold)
      expect.soft(status.shouldObserve).toBe(calls === 1)
      expect(observer.doStreamCalls).toHaveLength(calls)
    } finally {
      await storage.close()
    }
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
