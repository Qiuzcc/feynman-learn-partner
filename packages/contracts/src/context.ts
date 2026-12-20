export const DEFAULT_CONTEXT_USAGE_LIMIT = 128_000

// History limits are decimal token budgets, independent of each model's native window.
export const CONTEXT_LIMIT_TIERS = [200_000, 400_000, 1_000_000] as const

export type ContextUsage = {
  enabled: boolean
  messageTokens: number
  messageThreshold: number
  observationTokens: number
  observationThreshold: number
  isCompacting: boolean
  canCompact: boolean
  lastObservedAt: string | null
  generationCount: number
}

export type ContextCompactResult = {
  usage: ContextUsage
  observed: boolean
  reflected: boolean
}

/** 当前记忆的估算值，不包含模型请求中的系统提示词等额外开销。 */
export function estimateContextTokens(
  usage: Pick<ContextUsage, 'messageTokens' | 'observationTokens'>,
): number {
  return usage.messageTokens + usage.observationTokens
}
