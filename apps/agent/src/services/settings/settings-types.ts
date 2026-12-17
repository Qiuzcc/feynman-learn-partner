import type { ReasoningLevel } from '@feynman-learn-partner/contracts'

export type ConversationRuntimeConfig = {
  modelEntryId: string
  connectionId: string
  providerId: string
  providerName: string
  baseUrl: string
  modelId: string
  /** Omitted for custom models, which do not support thinking-strength options. */
  reasoningLevel?: ReasoningLevel
  contextUsageLimit: number | null
}

export const CONTEXT_LIMIT_TIERS = [200_000, 400_000, 1_024_000] as const

export const DEFAULT_CONTEXT_LIMIT = 200_000

export function getAvailableContextLimits(
  contextWindow: number | null,
): number[] {
  if (contextWindow === null) return []
  return CONTEXT_LIMIT_TIERS.filter(tier => tier <= contextWindow)
}
