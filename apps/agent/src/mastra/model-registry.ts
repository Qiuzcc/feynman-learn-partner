import { DEFAULT_CONTEXT_USAGE_LIMIT } from '@feynman-learn-partner/contracts'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { RequestContext } from '@mastra/core/request-context'

import { ConversationConfigurationError } from '../server/conversation-service'
import type { ConversationRuntimeConfig } from '../server/settings-types'
import { createOpenAICompatibleModel } from './model'

export const RUNTIME_CONFIG_CONTEXT_KEY = 'conversation-runtime-config'
export const RUNTIME_API_KEY_CONTEXT_KEY = 'runtime-api-key'
export const OBSERVATION_MESSAGE_TOKENS = DEFAULT_CONTEXT_USAGE_LIMIT

/** Resolves the configured default conversation model for requests that carry
 * no per-conversation snapshot, such as Mastra's agent list route. */
export type RuntimeModelFallback = () => Promise<{
  config: ConversationRuntimeConfig
  apiKey: string
} | null>

/** Callable form of `DynamicArgument<MastraModelConfig>` for agent and memory
 * options, so callers can invoke it directly in tests and wiring code. */
export type RuntimeModelResolver = (args: {
  requestContext: RequestContext
}) => Promise<MastraModelConfig>

export type RuntimeModelSettings = {
  getConversationRuntimeConfig: () => Promise<ConversationRuntimeConfig>
  getConnectionApiKey: (connectionId: string) => Promise<string | null>
}

/** Falls back to the configured default conversation model. Returns null when
 * defaults are absent so the caller keeps reporting the original error. */
export function createDefaultRuntimeModelFallback(
  settings: RuntimeModelSettings,
): RuntimeModelFallback {
  return async () => {
    const config = await settings
      .getConversationRuntimeConfig()
      .catch(error => {
        if (error instanceof ConversationConfigurationError) return null
        throw error
      })
    if (!config) return null

    const apiKey = await settings.getConnectionApiKey(config.connectionId)
    return apiKey ? { config, apiKey } : null
  }
}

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

export function createRuntimeModelResolver(
  fallback?: RuntimeModelFallback,
): RuntimeModelResolver {
  return args => resolveRuntimeModel(args, fallback)
}

export async function resolveRuntimeModel(
  {
    requestContext,
  }: {
    requestContext: RequestContext
  },
  fallback?: RuntimeModelFallback,
): Promise<MastraModelConfig> {
  const config = requestContext.get(RUNTIME_CONFIG_CONTEXT_KEY) as
    ConversationRuntimeConfig | undefined
  if (config) {
    const apiKey = requestContext.get(RUNTIME_API_KEY_CONTEXT_KEY)
    if (typeof apiKey !== 'string' || !apiKey) {
      throw new Error('Runtime API key is missing')
    }
    return createRuntimeModel(config, apiKey)
  }

  const resolved = await fallback?.()
  if (resolved) return createRuntimeModel(resolved.config, resolved.apiKey)

  throw new Error('Conversation runtime config is missing')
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
