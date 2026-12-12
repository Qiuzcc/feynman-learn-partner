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
