import { readFileSync } from 'node:fs'

import { LibSQLStore } from '@mastra/libsql'
import { describe, expect, it } from 'vitest'

import { createAgentMemory } from '../memory'
import { createOpenAICompatibleModel } from '../model'
import { createPersonalAssistant } from './personal-assistant'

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

  it('loads instructions from the markdown prompt file', async () => {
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

    const md = readFileSync(
      new URL('../prompts/personal-assistant.md', import.meta.url),
      'utf-8',
    ).trimEnd()
    expect(String(await agent.getInstructions())).toBe(md)

    await memory.settled()
    await storage.close()
  })
})
