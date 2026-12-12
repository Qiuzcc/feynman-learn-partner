import { LibSQLStore } from '@mastra/libsql'
import { RequestContext } from '@mastra/core/request-context'
import { describe, expect, it } from 'vitest'

import type { ConversationRuntimeConfig } from '../../server/settings-types'
import { createAgentMemory } from '../memory'
import {
  RUNTIME_API_KEY_CONTEXT_KEY,
  RUNTIME_CONFIG_CONTEXT_KEY,
  resolveRuntimeModel,
} from '../model-registry'
import {
  PERSONAL_ASSISTANT_INSTRUCTIONS,
  createPersonalAssistant,
} from './personal-assistant'

describe('personal assistant', () => {
  it('registers both DeepSeek tools with resource-scoped memory', async () => {
    const storage = new LibSQLStore({ id: 'agent-storage', url: ':memory:' })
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
    const storage = new LibSQLStore({ id: 'agent-storage', url: ':memory:' })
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
      reasoningLevel: 'deep',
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

  it('uses the inline instructions constant', async () => {
    const storage = new LibSQLStore({ id: 'agent-storage', url: ':memory:' })
    const memory = createAgentMemory(storage, resolveRuntimeModel)
    const agent = createPersonalAssistant({
      memory,
      model: resolveRuntimeModel,
      getWebSearchApiKey: async () => null,
    })

    expect(String(await agent.getInstructions())).toBe(
      PERSONAL_ASSISTANT_INSTRUCTIONS,
    )

    await memory.settled()
    await storage.close()
  })
})
