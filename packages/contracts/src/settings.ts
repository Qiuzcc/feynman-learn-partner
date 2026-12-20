export const REASONING_LEVELS = [
  'none',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const
export type ReasoningLevel = (typeof REASONING_LEVELS)[number]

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
  defaultReasoningLevel?: ReasoningLevel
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

export type WorkflowStageModel = {
  modelEntryId: string
  reasoningLevel?: ReasoningLevel
}

export type WorkflowModels =
  | { mode: 'follow' }
  | {
      mode: 'custom'
      outline: WorkflowStageModel
      document: WorkflowStageModel
    }

export type SettingsSnapshot = {
  workflowModels: WorkflowModels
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
    reasoningLevel: ReasoningLevel | null
    contextUsageLimit: number | null
  }
}

export type SettingsResponse = SettingsSnapshot & {
  providerPresets: ProviderPreset[]
}

export type CreateModelInput = {
  modelId: string
  displayName?: string
  contextWindow?: number
  reasoningLevels?: ReasoningLevel[]
}

export type CreateModelsInput = {
  providerId: string
  providerName: string
  baseUrl: string
  apiKey?: string
  models: CreateModelInput[]
}

export type UpdateModelInput = {
  displayName?: string
  contextWindow?: number | null
  apiKey?: string
}

export type SaveWebSearchInput = {
  apiKey: string
}

export type SaveConversationDefaultsInput = {
  modelEntryId: string
  reasoningLevel?: ReasoningLevel
  contextUsageLimit?: number | null
}

export type SpeechProvider = 'bailian' | 'volcengine'

type SpeechProviderSummary = {
  displayName: string
  modelLabel: string
  apiKeyUrl: string
  docsUrl: string
  configured: boolean
}

export type SpeechProviderSettings = SpeechProviderSummary &
  (
    | { provider: 'bailian'; workspaceId: string | null }
    | {
        provider: 'volcengine'
        resourceOptions: readonly { id: string; label: string }[]
        defaultResourceId: string
        resourceId: string | null
      }
  )

export type SpeechSettingsResponse = {
  version: number
  active: SpeechProvider | null
  providers: SpeechProviderSettings[]
}

export type SaveSpeechInput =
  | {
      provider: 'bailian'
      apiKey?: string
      workspaceId?: string
      resourceId?: never
    }
  | {
      provider: 'volcengine'
      apiKey?: string
      resourceId?: string
      workspaceId?: never
    }
