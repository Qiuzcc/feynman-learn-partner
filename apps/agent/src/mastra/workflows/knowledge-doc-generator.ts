import { Agent } from '@mastra/core/agent'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { RequestContext } from '@mastra/core/request-context'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import type { DocSource } from './knowledge-doc-transcript'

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
  runtimeConfig?: ConversationRuntimeConfig | undefined
  runtimeRef?: KnowledgeDocRuntimeRef | undefined
}
export type KnowledgeDocGenerator = {
  generateOutline(
    input: KnowledgeDocGeneratorInput & {
      threadTitle: string
      transcript: string
      sources: DocSource[]
    },
    context?: KnowledgeDocGeneratorContext,
  ): Promise<string>
  generateDocument(
    input: KnowledgeDocGeneratorInput & {
      transcript: string
      sources: DocSource[]
      outline: string
    },
    context?: KnowledgeDocGeneratorContext,
  ): Promise<string>
}

function formatSources(sources: DocSource[]): string {
  if (sources.length === 0) return '（无）'
  return sources
    .map(source => `- ${source.title ? `${source.title}：` : ''}${source.url}`)
    .join('\n')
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
    async generateOutline(
      { threadTitle, transcript, sources, runtimeConfig },
      context,
    ) {
      const agent = await createAgent(runtimeConfig, context)
      const result = await agent.generate(
        `基于以下内容提炼归纳内容大纲。输出一个标题和无序列表，无序列表默认嵌套 2 层，如有必要最多嵌套 3 层。

【会话标题】：${threadTitle}

【会话记录】：
${transcript}

【引用资料】：
${formatSources(sources)}`,
        { abortSignal: context?.abortSignal },
      )
      return result.text
    },

    async generateDocument(
      { transcript, sources, outline, runtimeConfig },
      context,
    ) {
      const agent = await createAgent(runtimeConfig, context)
      const result = await agent.generate(
        `基于【会话记录】与【引用资料】，按【内容大纲】的结构输出一份完整的知识文档。

【内容大纲】：
${outline}

【会话记录】：
${transcript}

【引用资料】：
${formatSources(sources)}`,
        { abortSignal: context?.abortSignal },
      )
      return result.text
    },
  }
}
