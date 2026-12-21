import {
  CONTEXT_LIMIT_TIERS,
  type ReasoningLevel,
} from '@feynman-learn-partner/contracts'
import type { ModelEntry } from '@/lib/http/rpc-types'

export const DEFAULT_CONTEXT_LIMIT = 200_000

export function getAvailableContextLimits(
  contextWindow: number | null,
): number[] {
  if (contextWindow === null) return []
  return CONTEXT_LIMIT_TIERS.filter(tier => tier <= contextWindow)
}

export function formatContextWindow(value: number): string {
  if (value === 1_000_000 || value === 1_048_576) return '1M'
  return `${Math.round(value / 1000)}K`
}

export function supportsReasoning(model: ModelEntry): boolean {
  return model.providerId !== 'custom' && model.reasoningLevels.length > 0
}

export function defaultReasoningLevel(
  model: ModelEntry,
): ReasoningLevel | undefined {
  if (!supportsReasoning(model)) return undefined
  return model.defaultReasoningLevel &&
    model.reasoningLevels.includes(model.defaultReasoningLevel)
    ? model.defaultReasoningLevel
    : model.reasoningLevels[0]
}

export function defaultContextLimit(model: ModelEntry): number | null {
  const limits = getAvailableContextLimits(model.contextWindow ?? null)
  return limits.includes(DEFAULT_CONTEXT_LIMIT) ? DEFAULT_CONTEXT_LIMIT : null
}

export function normalizeModelConfig(
  model: ModelEntry,
  config: {
    reasoningLevel: ReasoningLevel | null
    contextUsageLimit: number | null
  },
): { reasoningLevel: ReasoningLevel | null; contextUsageLimit: number | null } {
  const reasoningLevel =
    supportsReasoning(model) &&
    config.reasoningLevel &&
    model.reasoningLevels.includes(config.reasoningLevel)
      ? config.reasoningLevel
      : (defaultReasoningLevel(model) ?? null)
  const limits = getAvailableContextLimits(model.contextWindow ?? null)
  const contextUsageLimit =
    config.contextUsageLimit !== null &&
    limits.includes(config.contextUsageLimit)
      ? config.contextUsageLimit
      : defaultContextLimit(model)
  return { reasoningLevel, contextUsageLimit }
}

export function platformModelName(model: ModelEntry) {
  const name = model.displayName || model.modelId
  return model.providerId === 'bailian' || model.providerId === 'volcengine'
    ? name + ' · ' + model.providerName
    : name
}
