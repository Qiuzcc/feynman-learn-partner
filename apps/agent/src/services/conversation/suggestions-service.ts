import { generateText, type LanguageModel } from 'ai'
import { z } from 'zod'

import { parseProfile } from '../../mastra/memory/profile'
import { createRuntimeModel } from '../../mastra/models/model-registry'
import type { ConversationRuntimeConfig } from '../settings/settings-types'

const suggestionsSchema = z.object({
  suggestions: z.array(z.string().trim().min(1).max(120)).length(3),
})

const SUGGESTION_PROMPT = `你是“费曼学习搭档”，一个学习助手 AI。
现在需要你生成恰好3条简短、各不相同的简体中文知识提问开场建议。
每条建议都必须围绕知识学习，
如果User working memory为空，建议所涉及的知识领域不受限制，可以是 IT 技术、经济、物理等各个领域；
如果User working memory不为空，则建议所涉及的知识领域应与User working memory中的学习主题相关，可以在主题相近范围发散。

仅返回一个符合该模式的 JSON 对象，不要编号或评论：
{"suggestions":["string","string","string"]}

User working memory:`

export type GenerateWelcomeSuggestionsInput = {
  runtimeConfig: ConversationRuntimeConfig
  apiKey: string
  fetchImpl?: typeof fetch
  workingMemory: string | null
  signal?: AbortSignal
}

export async function generateWelcomeSuggestions({
  runtimeConfig,
  fetchImpl,
  apiKey,
  workingMemory,
  signal,
}: GenerateWelcomeSuggestionsInput): Promise<string[]> {
  const profile = parseProfile(workingMemory)
  const content = Object.keys(profile).length
    ? JSON.stringify(profile)
    : '(empty)'
  const { text } = await generateText({
    model: createRuntimeModel(
      runtimeConfig,
      apiKey,
      fetchImpl,
    ) as LanguageModel,
    prompt: `${SUGGESTION_PROMPT}${content}`,
    ...(signal ? { abortSignal: signal } : {}),
  })

  return suggestionsSchema.parse(JSON.parse(text)).suggestions
}
