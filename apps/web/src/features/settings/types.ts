export type ReasoningLevel = 'off' | 'standard' | 'deep'
export type ModelStatus = 'connected' | 'untested' | 'error'

export type ModelTestResult =
  | { modelId: string; success: true }
  | { modelId: string; success: false; error: string }

export type ProviderModelPreset = {
  id: string
  displayName?: string
  contextWindow?: number
  reasoningLevels?: ReasoningLevel[]
  defaultReasoningLevel?: ReasoningLevel
}

export type ProviderPreset = {
  id: string
  displayName: string
  shortName: string
  baseUrl: string
  apiKeyUrl: string
  enabled: boolean
  models: ProviderModelPreset[]
}

export type ModelEntry = {
  id: string
  connectionId: string
  providerId: string
  providerName: string
  baseUrl: string
  modelId: string
  displayName?: string
  contextWindow?: number
  reasoningLevels: ReasoningLevel[]
  status: ModelStatus
  lastTestedAt?: string
  lastError?: string
}

export type ModelConnectionSummary = {
  id: string
  providerId: string
  providerName: string
  baseUrl: string
  apiKeyConfigured: boolean
}

export type SettingsSnapshot = {
  models: ModelEntry[]
  connections: ModelConnectionSummary[]
  webSearch: {
    provider: 'deepseek'
    apiKeyConfigured: boolean
    status: ModelStatus
    lastTestedAt?: string
    lastError?: string
  }
  conversationDefaults: {
    modelEntryId: string | null
    reasoningLevel: ReasoningLevel
    contextUsageLimit: number | null
  }
}

export type SettingsResponse = SettingsSnapshot & {
  providerPresets: ProviderPreset[]
}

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
