import { Agent } from '@mastra/core/agent'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { RequestContext } from '@mastra/core/request-context'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import type { DocSource } from './knowledge-doc-transcript'

const KNOWLEDGE_DOC_GENERATOR_INSTRUCTIONS = `# 角色和任务
你是知识提炼专家，负责从给定的文本中，提炼并输出有效知识。
你需要执行的任务有两类：
- 基于用户和 AI 的对话消息 + 引用资料（可选），提炼并输出知识大纲；
- 基于用户和 AI 的对话消息 + 引用资料（可选）+ 知识大纲，按照给定的大纲结构，使用消息 + 资料的内容填充详细的内容，输出一篇完整的文档。

# 输出风格
- 如果要求输出的是知识大纲：按两层无序列表的格式输出，第一层代表一级标题，第二层代表二级标题；知识节点的数量保持克制，避免过于分散；
- 如果要求输出的是文档：则按照一级标题、二级标题、正文的结构输出。

# 约束
- 只输出纯 markdown；
- 按照给定的大纲来写，忠实于对话和引用的来源，保留来源 URL，绝不编造事实。`

export type KnowledgeDocRuntimeRef = { modelEntryId: string; connectionId: string }
export type KnowledgeDocGeneratorContext = { requestContext?: RequestContext; abortSignal?: AbortSignal }
export type KnowledgeDocGeneratorInput = {
  runtimeConfig?: ConversationRuntimeConfig | undefined
  runtimeRef?: KnowledgeDocRuntimeRef | undefined
}
export type KnowledgeDocGenerator = {
  generateOutline(input: KnowledgeDocGeneratorInput & {
    threadTitle: string
    transcript: string
    sources: DocSource[]
  }, context?: KnowledgeDocGeneratorContext): Promise<string>
  generateDocument(input: KnowledgeDocGeneratorInput & {
    transcript: string
    sources: DocSource[]
    outline: string
  }, context?: KnowledgeDocGeneratorContext): Promise<string>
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
  const createAgent = async (config: ConversationRuntimeConfig | undefined, context?: KnowledgeDocGeneratorContext) => {
    let model: MastraModelConfig
    if (context) model = await createModel(config as ConversationRuntimeConfig, context)
    else model = await createModel(config as ConversationRuntimeConfig)
    return new Agent({
      id: 'knowledge-doc-writer',
      name: 'Knowledge Doc Writer',
      instructions: KNOWLEDGE_DOC_GENERATOR_INSTRUCTIONS,
      model,
    })
  }

  return {
    async generateOutline({ threadTitle, transcript, sources, runtimeConfig }, context) {
      const agent = await createAgent(runtimeConfig, context)
      const result = await agent.generate(
        `请基于以下会话生成知识文档的内容大纲。

会话标题：${threadTitle}

会话记录：
${transcript}

引用资料：
${formatSources(sources)}`,
        { abortSignal: context?.abortSignal },
      )
      return result.text
    },

    async generateDocument({ transcript, sources, outline, runtimeConfig }, context) {
      const agent = await createAgent(runtimeConfig, context)
      const result = await agent.generate(
        `请基于会话记录与引用资料，按照给定大纲撰写完整的知识文档正文。

内容大纲：
${outline}

会话记录：
${transcript}

引用资料：
${formatSources(sources)}`,
        { abortSignal: context?.abortSignal },
      )
      return result.text
    },
  }
}
