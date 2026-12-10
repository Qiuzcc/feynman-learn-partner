import { Agent } from '@mastra/core/agent'
import type { MastraModelConfig } from '@mastra/core/llm'

import type { DocSource } from './knowledge-doc-transcript'

export type KnowledgeDocGenerator = {
  generateOutline(input: {
    threadTitle: string
    transcript: string
    sources: DocSource[]
  }): Promise<string>
  generateDocument(input: {
    transcript: string
    sources: DocSource[]
    outline: string
  }): Promise<string>
}

const INSTRUCTIONS = `You turn chat conversations into knowledge documents.
Output pure markdown only, never wrap the whole answer in code fences.
Write in the same language as the conversation.
For outlines: the first line is an H1 article title, followed by H2 sections with bullet points.
For documents: follow the given outline, stay faithful to the conversation and cited sources, keep source URLs, and never invent facts.`

function formatSources(sources: DocSource[]): string {
  if (sources.length === 0) return '（无）'
  return sources
    .map(source => `- ${source.title ? `${source.title}：` : ''}${source.url}`)
    .join('\n')
}

export function createKnowledgeDocGenerator({
  model,
}: {
  model: MastraModelConfig
}): KnowledgeDocGenerator {
  const agent = new Agent({
    id: 'knowledge-doc-writer',
    name: 'Knowledge Doc Writer',
    instructions: INSTRUCTIONS,
    model,
  })

  return {
    async generateOutline({ threadTitle, transcript, sources }) {
      const result = await agent.generate(
        `请基于以下会话生成知识文档的内容大纲（H1 文章标题 + H2 章节要点）。

会话标题：${threadTitle}

会话记录：
${transcript}

引用资料：
${formatSources(sources)}`,
      )
      return result.text
    },

    async generateDocument({ transcript, sources, outline }) {
      const result = await agent.generate(
        `请基于会话记录与引用资料，按照给定大纲撰写完整的知识文档正文。

内容大纲：
${outline}

会话记录：
${transcript}

引用资料：
${formatSources(sources)}`,
      )
      return result.text
    },
  }
}
