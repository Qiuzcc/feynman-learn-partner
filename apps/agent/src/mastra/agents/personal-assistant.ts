import { Agent } from '@mastra/core/agent'
import type { AgentConfig } from '@mastra/core/agent'
import type { Memory } from '@mastra/memory'
import type { RequestContext } from '@mastra/core/request-context'

import { createWebFetchTool } from '../tools/web-fetch'
import { createWebSearchTool } from '../tools/web-search'

export const PERSONAL_ASSISTANT_INSTRUCTIONS = `You are a helpful personal assistant.

Use web-search when a question depends on current or external information.
Use web-fetch to read a specific source URL before summarizing or quoting it.
Keep source URLs in your answer and never invent search or page content.
Remember explicit user facts such as name, preferences, and goals when the user shares them.
If a web tool fails, explain the failure clearly and continue with the information you have.`

type PersonalAssistantOptions = {
  memory: Memory
  model: AgentConfig['model']
  getWebSearchApiKey: (requestContext?: RequestContext) => Promise<string | null>
  fetchImpl?: typeof fetch
}

export function createPersonalAssistant({
  memory,
  model,
  getWebSearchApiKey,
  fetchImpl,
}: PersonalAssistantOptions): Agent {
  return new Agent({
    id: 'personalAssistant',
    name: 'Personal Assistant',
    instructions: PERSONAL_ASSISTANT_INSTRUCTIONS,
    model,
    tools: {
      webSearchTool: createWebSearchTool({ getApiKey: getWebSearchApiKey, ...(fetchImpl ? { fetchImpl } : {}) }),
      webFetchTool: createWebFetchTool({ getApiKey: getWebSearchApiKey, ...(fetchImpl ? { fetchImpl } : {}) }),
    },
    memory,
    defaultOptions: {
      /** 本次 run 最多执行多少个“模型调用 + 工具调用”步
       * 默认值是 5，经常出现模型还在调搜索工具，就触发了上限，导致意外结束，没有任何正文输出。
       */
      maxSteps: 100,
    },
  })
}
