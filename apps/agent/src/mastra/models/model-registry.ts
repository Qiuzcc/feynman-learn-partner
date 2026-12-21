import { getAiServicePresets } from '../../services/settings/ai-service-model-presets'
import { DEFAULT_CONTEXT_USAGE_LIMIT } from '@feynman-learn-partner/contracts'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { RequestContext } from '@mastra/core/request-context'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import { createOpenAICompatibleModel } from './model'

export const RUNTIME_CONFIG_CONTEXT_KEY = 'conversation-runtime-config'
export const RUNTIME_API_KEY_CONTEXT_KEY = 'runtime-api-key'
export const OBSERVATION_MESSAGE_TOKENS = DEFAULT_CONTEXT_USAGE_LIMIT

/** Callable form of `DynamicArgument<MastraModelConfig>` for agent and memory
 * options, so callers can invoke it directly in tests and wiring code. */
export type RuntimeModelResolver = (args: {
  requestContext: RequestContext
}) => Promise<MastraModelConfig>

export function createRuntimeModel(
  config: ConversationRuntimeConfig,
  apiKey: string,
  fetchImpl?: typeof fetch,
): MastraModelConfig {
  return createOpenAICompatibleModel({
    baseURL: config.baseUrl,
    modelId: config.modelId,
    providerName: config.providerName,
    apiKey,
    ...(fetchImpl ? { fetchImpl } : {}),
  })
}

export async function resolveRuntimeModel({
  requestContext,
}: {
  requestContext: RequestContext
}): Promise<MastraModelConfig> {
  const config = requestContext.get(RUNTIME_CONFIG_CONTEXT_KEY) as
    ConversationRuntimeConfig | undefined
  if (config) {
    const apiKey = requestContext.get(RUNTIME_API_KEY_CONTEXT_KEY)
    if (typeof apiKey !== 'string' || !apiKey) {
      throw new Error('Runtime API key is missing')
    }
    return createRuntimeModel(config, apiKey)
  }

  throw new Error('Conversation runtime config is missing')
}

export function toReasoningProviderOptions(
  config: Pick<
    ConversationRuntimeConfig,
    'providerId' | 'modelId' | 'reasoningLevel'
  >,
) {
  if (config.providerId === 'custom' || !config.reasoningLevel) return undefined
  if (config.providerId === 'bailian' || config.providerId === 'volcengine') {
    const model = getAiServicePresets([config.providerId])[0]?.models.find(
      m => m.id === config.modelId,
    )
    if (!model?.reasoningLevels?.includes(config.reasoningLevel))
      return undefined
    if (config.providerId === 'volcengine' && config.reasoningLevel === 'xhigh')
      return { openaiCompatible: { reasoningEffort: 'max' } }
  }
  return { openaiCompatible: { reasoningEffort: config.reasoningLevel } }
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
