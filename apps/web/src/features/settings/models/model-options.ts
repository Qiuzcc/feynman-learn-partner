import { type ReasoningLevel } from '@feynman-learn-partner/contracts'
import type { ModelEntry } from '@/lib/http/rpc-types'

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

export function normalizeModelConfig(
  model: ModelEntry,
  config: {
    reasoningLevel: ReasoningLevel | null
  },
): { reasoningLevel: ReasoningLevel | null } {
  const reasoningLevel =
    supportsReasoning(model) &&
    config.reasoningLevel &&
    model.reasoningLevels.includes(config.reasoningLevel)
      ? config.reasoningLevel
      : (defaultReasoningLevel(model) ?? null)
  return { reasoningLevel }
}

export function platformModelName(model: ModelEntry) {
  const name = model.displayName || model.modelId
  return model.providerId === 'bailian' || model.providerId === 'volcengine'
    ? name + ' · ' + model.providerName
    : name
}
