import { z } from 'zod'
export const usage = z.strictObject({
  enabled: z.boolean(),
  messageTokens: z.number(),
  messageThreshold: z.number(),
  observationTokens: z.number(),
  observationThreshold: z.number(),
  isCompacting: z.boolean(),
  canCompact: z.boolean(),
  lastObservedAt: z.string().nullable(),
  generationCount: z.number(),
})
export const compactResult = z.strictObject({
  usage,
  observed: z.boolean(),
  reflected: z.boolean(),
})
export type ContextUsage = z.output<typeof usage>
export type ContextCompactResult = z.output<typeof compactResult>
