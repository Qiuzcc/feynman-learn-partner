export const DEFAULT_CONTEXT_USAGE_LIMIT = 128_000

// History limits are decimal token budgets, independent of each model's native window.
export const CONTEXT_LIMIT_TIERS = [200_000, 400_000, 1_000_000] as const

/** 当前记忆的估算值，不包含模型请求中的系统提示词等额外开销。 */
export function estimateContextTokens(usage: {
  messageTokens: number
  observationTokens: number
}): number {
  return usage.messageTokens + usage.observationTokens
}
