import { Agent } from '@mastra/core/agent'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { RequestContext } from '@mastra/core/request-context'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'

const KNOWLEDGE_DOC_GENERATOR_INSTRUCTIONS = `你是知识提炼 AI，负责从给定的文本中，提炼总结有效知识。
只输出纯 markdown。
忠于给定的上下文，绝不编造事实。
`

export type KnowledgeDocRuntimeRef = {
  modelEntryId: string
  connectionId: string
}
export type KnowledgeDocGeneratorContext = {
  requestContext?: RequestContext
  abortSignal?: AbortSignal
}
export type KnowledgeDocGeneratorInput = {
  transcript: string
  runtimeConfig?: ConversationRuntimeConfig | undefined
  runtimeRef?: KnowledgeDocRuntimeRef | undefined
}
export type KnowledgeDocGenerator = {
  generateOutline(
    input: KnowledgeDocGeneratorInput,
    context?: KnowledgeDocGeneratorContext,
  ): Promise<string>
  generateDocument(
    input: KnowledgeDocGeneratorInput & { outline: string },
    context?: KnowledgeDocGeneratorContext,
  ): Promise<string>
}

export function createKnowledgeDocGenerator({
  createModel,
}: {
  createModel: (
    config: ConversationRuntimeConfig,
    context?: KnowledgeDocGeneratorContext,
  ) => MastraModelConfig | Promise<MastraModelConfig>
}): KnowledgeDocGenerator {
  const createAgent = async (
    config: ConversationRuntimeConfig | undefined,
    context?: KnowledgeDocGeneratorContext,
  ) => {
    let model: MastraModelConfig
    if (context)
      model = await createModel(config as ConversationRuntimeConfig, context)
    else model = await createModel(config as ConversationRuntimeConfig)
    return new Agent({
      id: 'knowledge-doc-writer',
      name: 'Knowledge Doc Writer',
      instructions: KNOWLEDGE_DOC_GENERATOR_INSTRUCTIONS,
      model,
    })
  }

  return {
    async generateOutline({ transcript, runtimeConfig }, context) {
      const agent = await createAgent(runtimeConfig, context)
      const result = await agent.generate(
        `基于以下内容提炼归纳内容大纲。
输出结构：
- 一个大纲标题（only one）
- 若干个章节，章节的内容使用正文中嵌套的无序列表表达，不要使用标题

要求：
- 忠于给定的上下文，不编造事实。
- 输出内容应符合大纲的定位，保持一定的抽象摘要，避免包含过于细节的内容

【会话记录 start】：
${transcript}
【会话记录 end】`,
        { abortSignal: context?.abortSignal },
      )
      return result.text
    },

    async generateDocument({ transcript, outline, runtimeConfig }, context) {
      const agent = await createAgent(runtimeConfig, context)
      const result = await agent.generate(
        `基于【会话记录】，按【内容大纲】的结构输出一份完整的知识文档。

【内容大纲 start】：
${outline}
【内容大纲 end】

【会话记录 start】：
${transcript}
【会话记录 end】`,
        { abortSignal: context?.abortSignal },
      )
      return result.text
    },
  }
}
