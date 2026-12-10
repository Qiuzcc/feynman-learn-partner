import { Agent } from '@mastra/core/agent'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { Memory } from '@mastra/memory'

import { loadPrompt } from '../prompts/load-prompt'
import { webFetchTool } from '../tools/web-fetch'
import { webSearchTool } from '../tools/web-search'

type PersonalAssistantOptions = {
  memory: Memory
  model: MastraModelConfig
}

export function createPersonalAssistant({
  memory,
  model,
}: PersonalAssistantOptions): Agent {
  return new Agent({
    id: 'personalAssistant',
    name: 'Personal Assistant',
    instructions: loadPrompt('personal-assistant'),
    model,
    tools: { webSearchTool, webFetchTool },
    memory,
  })
}
