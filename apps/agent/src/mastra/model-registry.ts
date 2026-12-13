import { DEFAULT_CONTEXT_USAGE_LIMIT } from '@mastra-demo/contracts'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { RequestContext } from '@mastra/core/request-context'

import type { ConversationRuntimeConfig } from '../server/settings-types'
import { createOpenAICompatibleModel } from './model'

export const RUNTIME_CONFIG_CONTEXT_KEY = 'conversation-runtime-config'
export const RUNTIME_API_KEY_CONTEXT_KEY = 'runtime-api-key'
export const OBSERVATION_MESSAGE_TOKENS = DEFAULT_CONTEXT_USAGE_LIMIT

export function createRuntimeModel(
  config: ConversationRuntimeConfig,
  apiKey: string,
): MastraModelConfig {
  return createOpenAICompatibleModel({
    baseURL: config.baseUrl,
    modelId: config.modelId,
    providerName: config.providerName,
    apiKey,
  })
}

export async function resolveRuntimeModel({
  requestContext,
}: {
  requestContext: RequestContext
}): Promise<MastraModelConfig> {
  const config = requestContext.get(RUNTIME_CONFIG_CONTEXT_KEY) as
    ConversationRuntimeConfig | undefined
  if (!config) {
    throw new Error('Conversation runtime config is missing')
  }

  const apiKey = requestContext.get(RUNTIME_API_KEY_CONTEXT_KEY)
  if (typeof apiKey !== 'string' || !apiKey) {
    throw new Error('Runtime API key is missing')
  }

  return createRuntimeModel(config, apiKey)
}

export function toReasoningProviderOptions(
  config: ConversationRuntimeConfig,
): Record<string, unknown> | undefined {
  if (config.providerId === 'custom') {
    return undefined
  }
  if (config.reasoningLevel === 'standard') {
    return { openaiCompatible: { reasoningEffort: 'medium' } }
  }
  if (config.reasoningLevel === 'deep') {
    return { openaiCompatible: { reasoningEffort: 'high' } }
  }
  return undefined
}

export function toMemoryOptions(config: ConversationRuntimeConfig): {
  observationalMemory?: { messageTokens: number }
} {
  // null means no configured override: keep the memory singleton's intentional
  // default rather than treating the historical usage limit as a threshold.
  return config.contextUsageLimit === null
    ? {}
    : {
        observationalMemory: {
          messageTokens: Math.floor(config.contextUsageLimit * 0.8),
        },
      }
}
