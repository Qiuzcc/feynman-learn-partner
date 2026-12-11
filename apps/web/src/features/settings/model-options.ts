export const CONTEXT_LIMIT_TIERS = [200_000, 400_000, 1_024_000] as const

export const DEFAULT_CONTEXT_LIMIT = 200_000

export function getAvailableContextLimits(
  contextWindow: number | null,
): number[] {
  if (contextWindow === null) return []
  return CONTEXT_LIMIT_TIERS.filter(tier => tier <= contextWindow)
}
