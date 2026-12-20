import type {
  InferResponseType as Result,
  InferRequestType as Input,
} from 'hono/client'
import type { workspaceClient } from './rpc'
type Client = ReturnType<typeof workspaceClient>
type Settings = Client['settings']
export type SettingsResponse = Result<Settings['$get'], 200>
export type SettingsSnapshot = Omit<
  SettingsResponse,
  'providerPresets' | 'version'
>
export type ModelEntry = SettingsResponse['models'][number]
export type ModelStatus = ModelEntry['status']
export type ProviderPreset = SettingsResponse['providerPresets'][number]
export type ProviderModelPreset = ProviderPreset['models'][number]
export type ModelConnectionSummary = SettingsResponse['connections'][number]
export type WorkflowModels = SettingsResponse['workflowModels']
export type WorkflowStageModel = Extract<
  WorkflowModels,
  { mode: 'custom' }
>['outline']
export type ModelTestResult = NonNullable<
  Result<Settings['models']['$post'], 502>['results']
>[number]
export type SpeechSettingsResponse = Result<Settings['speech']['$get'], 200>
export type SpeechProviderSettings = SpeechSettingsResponse['providers'][number]
export type SpeechProvider = SpeechProviderSettings['provider']
export type SaveSpeechInput = Input<Settings['speech']['$put']>['json']
export type CreateModelsInput = Input<Settings['models']['$post']>['json']
export type CreateModelInput = CreateModelsInput['models'][number]
export type UpdateModelInput = Input<Settings['models'][':id']['$put']>['json']
export type SaveWebSearchInput = Input<Settings['web-search']['$put']>['json']
export type SaveConversationDefaultsInput = Input<
  Settings['conversation-defaults']['$put']
>['json']
