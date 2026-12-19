import { InMemoryStore } from '@mastra/core/storage'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test'
import { RequestContext } from '@mastra/core/request-context'
import { describe, expect, it } from 'vitest'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import { createAgentMemory } from '../memory/memory'
import {
  RUNTIME_API_KEY_CONTEXT_KEY,
  RUNTIME_CONFIG_CONTEXT_KEY,
  resolveRuntimeModel,
} from '../models/model-registry'
import { createPersonalAssistant } from './personal-assistant'

describe('personal assistant', () => {
  it('restores model token counts from saved history after a streamed turn', async () => {
    const storage = new InMemoryStore({ id: 'usage-test' })
    const model = new MockLanguageModelV4({
      doStream: {
        stream: convertArrayToReadableStream([
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'hello' },
          { type: 'text-end', id: '1' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: {
              inputTokens: {
                total: 5000,
                noCache: 5000,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: { total: 100, text: 100, reasoning: 0 },
            },
          },
        ]),
      },
    })
    const memory = createAgentMemory(storage, model)
    const agent = createPersonalAssistant({
      memory,
      model,
      getWebSearchApiKey: async () => null,
    })
    const ids = { threadId: 'thread', resourceId: 'resource' }
    try {
      await memory.createThread({ ...ids, title: 'Test' })
      const response = await agent.stream('Hi', {
        memory: { thread: ids.threadId, resource: ids.resourceId },
      })
      await response.consumeStream()
      await memory.settled(ids)
      const history = await createAgentMemory(storage, model).recall(ids)
      const messages = toAISdkMessages(history.messages, { version: 'v7' })
      expect(
        messages.find(m => m.role === 'assistant')?.metadata,
      ).toMatchObject({
        steps: [{ usage: { inputTokens: 5000, outputTokens: 100 } }],
      })
    } finally {
      await storage.close()
    }
  })

  it('registers both DeepSeek tools with resource-scoped memory', async () => {
    const storage = new InMemoryStore({ id: 'agent-storage' })
    const memory = createAgentMemory(storage, resolveRuntimeModel)
    const agent = createPersonalAssistant({
      memory,
      model: resolveRuntimeModel,
      getWebSearchApiKey: async () => null,
    })

    const tools = await agent.listTools()

    expect(agent.id).toBe('personalAssistant')
    expect(await agent.getMemory()).toBe(memory)
    const toolIds = Object.values(tools).flatMap(tool =>
      'id' in tool ? [tool.id] : [],
    )
    expect(toolIds.sort()).toEqual(['web-fetch', 'web-search'])

    await memory.settled()
    await storage.close()
  })

  it('resolves the Agent model from the current request context', async () => {
    const storage = new InMemoryStore({ id: 'agent-storage' })
    const memory = createAgentMemory(storage, resolveRuntimeModel)
    const agent = createPersonalAssistant({
      memory,
      model: resolveRuntimeModel,
      getWebSearchApiKey: async () => null,
    })
    const runtimeConfig: ConversationRuntimeConfig = {
      modelEntryId: 'model-a',
      connectionId: 'connection-a',
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      modelId: 'deepseek-reasoner',
      reasoningLevel: 'max',
      contextUsageLimit: 400_000,
    }
    const requestContext = new RequestContext()
    requestContext.set(RUNTIME_CONFIG_CONTEXT_KEY, runtimeConfig)
    requestContext.set(RUNTIME_API_KEY_CONTEXT_KEY, 'current-secret')

    const model = await agent.getModel({ requestContext })

    expect(model).toMatchObject({
      provider: 'DeepSeek.chat',
      modelId: 'deepseek-reasoner',
    })

    await memory.settled()
    await storage.close()
  })

  it('provides non-empty system instructions', async () => {
    const storage = new InMemoryStore({ id: 'agent-storage' })
    const memory = createAgentMemory(storage, resolveRuntimeModel)
    const agent = createPersonalAssistant({
      memory,
      model: resolveRuntimeModel,
      getWebSearchApiKey: async () => null,
    })

    expect(await agent.getInstructions()).toMatch(/\S/)

    await memory.settled()
    await storage.close()
  })
})
