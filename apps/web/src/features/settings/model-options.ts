import type { ModelEntry, ReasoningLevel } from '@feynman-learn-partner/contracts'

export const CONTEXT_LIMIT_TIERS = [200_000, 400_000, 1_024_000] as const

export const DEFAULT_CONTEXT_LIMIT = 200_000

export function getAvailableContextLimits(
  contextWindow: number | null,
): number[] {
  if (contextWindow === null) return []
  return CONTEXT_LIMIT_TIERS.filter(tier => tier <= contextWindow)
}

export function supportsReasoning(model: ModelEntry): boolean {
  return model.providerId !== 'custom' && model.reasoningLevels.length > 0
}

export function defaultReasoningLevel(model: ModelEntry): ReasoningLevel | undefined {
  if (!supportsReasoning(model)) return undefined
  return model.reasoningLevels.includes('standard')
    ? 'standard'
    : model.reasoningLevels[0]
}

export function defaultContextLimit(model: ModelEntry): number | null {
  const limits = getAvailableContextLimits(model.contextWindow ?? null)
  return limits.includes(DEFAULT_CONTEXT_LIMIT) ? DEFAULT_CONTEXT_LIMIT : null
}

export function normalizeModelConfig(
  model: ModelEntry,
  config: { reasoningLevel: ReasoningLevel | null; contextUsageLimit: number | null },
): { reasoningLevel: ReasoningLevel | null; contextUsageLimit: number | null } {
  const reasoningLevel =
    config.reasoningLevel && model.reasoningLevels.includes(config.reasoningLevel)
      ? config.reasoningLevel
      : (defaultReasoningLevel(model) ?? null)
  const limits = getAvailableContextLimits(model.contextWindow ?? null)
  const contextUsageLimit =
    config.contextUsageLimit !== null && limits.includes(config.contextUsageLimit)
      ? config.contextUsageLimit
      : defaultContextLimit(model)
  return { reasoningLevel, contextUsageLimit }
}
