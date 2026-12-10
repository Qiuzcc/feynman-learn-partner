import { LibSQLStore } from '@mastra/libsql'
import { describe, expect, it } from 'vitest'

import { createAgentMemory } from '../memory'
import { createOpenAICompatibleModel } from '../model'
import {
  PERSONAL_ASSISTANT_INSTRUCTIONS,
  createPersonalAssistant,
} from './personal-assistant'

describe('personal assistant', () => {
  it('registers both DeepSeek tools with resource-scoped memory', async () => {
    const storage = new LibSQLStore({ id: 'agent-storage', url: ':memory:' })
    const memory = createAgentMemory(
      storage,
      createOpenAICompatibleModel({
        baseURL: 'http://localhost:11434/v1',
        modelId: 'test-model',
        providerName: 'test',
      }),
    )
    const agent = createPersonalAssistant({
      memory,
      model: createOpenAICompatibleModel({
        baseURL: 'http://localhost:11434/v1',
        modelId: 'test-model',
        providerName: 'test',
      }),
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

  it('uses the inline instructions constant', async () => {
    const storage = new LibSQLStore({ id: 'agent-storage', url: ':memory:' })
    const memory = createAgentMemory(
      storage,
      createOpenAICompatibleModel({
        baseURL: 'http://localhost:11434/v1',
        modelId: 'test-model',
        providerName: 'test',
      }),
    )
    const agent = createPersonalAssistant({
      memory,
      model: createOpenAICompatibleModel({
        baseURL: 'http://localhost:11434/v1',
        modelId: 'test-model',
        providerName: 'test',
      }),
    })

    expect(String(await agent.getInstructions())).toBe(
      PERSONAL_ASSISTANT_INSTRUCTIONS,
    )

    await memory.settled()
    await storage.close()
  })
})
