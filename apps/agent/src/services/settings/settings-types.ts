import {
  CONTEXT_LIMIT_TIERS,
  type ReasoningLevel,
} from '@feynman-learn-partner/contracts'
import type { ModelTestResult } from '../../schemas/settings'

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

export const DEFAULT_CONTEXT_LIMIT = 200_000

export function chatContextLimit(contextWindow: number | null): number {
  return Math.min(contextWindow ?? DEFAULT_CONTEXT_LIMIT, DEFAULT_CONTEXT_LIMIT)
}

export function getAvailableContextLimits(
  contextWindow: number | null,
): number[] {
  if (contextWindow === null) return []
  return CONTEXT_LIMIT_TIERS.filter(tier => tier <= contextWindow)
}

export class SettingsError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly results?: ModelTestResult[],
  ) {
    super(message)
  }
}

export type SpeechConfig = {
  apiKey: string
  endpoint: string
  model: string
} & (
  | { provider: 'bailian'; auth: 'Bearer'; workspaceId: string }
  | { provider: 'volcengine'; auth: 'X-Api-Key'; resourceId: string }
)
export type Binding = Pick<
  ConversationRuntimeConfig,
  'modelEntryId' | 'connectionId' | 'reasoningLevel' | 'contextUsageLimit'
>
