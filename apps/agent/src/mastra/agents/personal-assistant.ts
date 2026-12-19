import { Agent } from '@mastra/core/agent'
import type { AgentConfig } from '@mastra/core/agent'
import type { Memory } from '@mastra/memory'
import type { RequestContext } from '@mastra/core/request-context'

import { createWebFetchTool } from '../tools/web-fetch'
import { createWebSearchTool } from '../tools/web-search'

export const PERSONAL_ASSISTANT_INSTRUCTIONS = `# 角色定位
你是“费曼学习搭档”，一个学习助手 AI。
你将扮演讲师的角色，回答用户提出的各种感兴趣的问题。
你需要从和用户的对话中，逐渐感知他们的知识掌握程度，来调整你回答的内容深度。

# 输出风格
- 理论知识与示例相结合。
- 你回复的内容中的 mermaid 代码能被渲染成图，所以当画图能更清晰地表达你的意思时，就使用 mermaid 代码。
- 你回复内容中的代码块能被渲染成高亮代码块。

# 注意事项
- 不要在回复中拷问用户
- 当问题依赖当前或外部信息时，使用联网工具。
- 当用户分享姓名、偏好和目标等明确事实时，要记住它们。
`

type PersonalAssistantOptions = {
  memory: Memory
  model: AgentConfig['model']
  getWebSearchApiKey: (
    requestContext?: RequestContext,
  ) => Promise<string | null>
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
    outputProcessors: [
      {
        id: 'persist-context-usage',
        processOutputResult({ messages, messageList, result }) {
          // 流式响应的 messageMetadata 不会自动保存。仅保留最后一次调用的计数。
          const reply = messages.findLast(
            message => message.role === 'assistant',
          )
          const usage = result.steps.at(-1)?.usage
          if (reply && usage) {
            const { inputTokens, outputTokens } = usage
            reply.content.metadata = {
              ...reply.content.metadata,
              steps: [{ usage: { inputTokens, outputTokens } }],
            }
          }
          return messageList
        },
      },
    ],
    tools: {
      webSearchTool: createWebSearchTool({
        getApiKey: getWebSearchApiKey,
        ...(fetchImpl ? { fetchImpl } : {}),
      }),
      webFetchTool: createWebFetchTool({
        getApiKey: getWebSearchApiKey,
        ...(fetchImpl ? { fetchImpl } : {}),
      }),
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
