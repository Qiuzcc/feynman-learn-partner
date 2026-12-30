import type {
  InferResponseType as Result,
  InferRequestType as Input,
} from 'hono/client'
import type { workspaceClient } from './rpc'
type Client = ReturnType<typeof workspaceClient>
type Settings = Client['settings']
type Services = Settings['ai-services']
export type ConnectServicesInput = Input<Services['$post']>['json']
export type ManageServiceInput = Input<Services['$put']>['json']
export type ConnectServicesResult = Result<Services['$post'], 200>
export type ServiceResult = ConnectServicesResult['results'][number]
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
type Docs = Client['knowledge-docs']
export type KnowledgeDocumentDetail = Result<
  Docs['import']['$post'],
  200
>['document']
export type KnowledgeDocumentSummary = Result<
  Docs['$get'],
  200
>['documents'][number]
export type ImportMarkdownInput = Input<Docs['import']['$post']>['json']
type Filters = Required<Input<Docs['$get']>['query']>
export type KnowledgeDocumentListOptions = Omit<Filters, 'q'> & {
  query: Filters['q']
}
type Run = Docs['runs'][':runId']
export type KnowledgeDocRun = Result<Run['$get'], 200>['run']
export type KnowledgeDocGenerationModel = NonNullable<
  NonNullable<KnowledgeDocRun['generationModels']>['outline']
>
export type KnowledgeDocStep = KnowledgeDocRun['steps'][number]
export type KnowledgeDocStepStatus = KnowledgeDocStep['status']
export type KnowledgeDocResumePayload = Input<Run['resume']['$post']>['json']
type Sessions = Client['retellings']
type Session = Sessions[':id']
export type Overview = Result<Sessions['overview']['$get'], 200>
export type SessionSummary = Result<Sessions['history']['$get'], 200>[number]
export type SessionDetail = Result<Session['$get'], 200>
export type CreateRetellingInput = Input<Sessions['$post']>['json']
export type PatchRetellingInput = Input<Session['$patch']>['json']
export type FinishInput = Input<Session['finish']['$post']>['json']
export type FinishResult = Result<Session['finish']['$post'], 200>
type Thread = Client['conversations'][':threadId']
export type ConversationDTO = Result<Thread['$get'], 200>['conversation']
export type ConversationModelConfig = NonNullable<
  ConversationDTO['modelConfig']
>
export type ConversationModelConfigInput = Input<
  Thread['model-config']['$put']
>['json']
export type ConversationMessagesPage = Result<Thread['messages']['$get'], 200>
export type ConversationMessagesOptions = Omit<
  Input<Thread['messages']['$get']>['query'],
  'limit'
> & { limit?: number }
export type ForkConversationResponse = Result<Thread['forks']['$post'], 200>
export type ContextUsage = Result<Client['context']['usage']['$get'], 200>
export type ContextCompactResult = Result<
  Client['context']['compact']['$post'],
  200
>
export type PublicStatus = Result<
  Client['public-services']['status']['$get'],
  200
>

type Organization = Client['conversations']['organization']
export type SidebarSnapshot = Result<Organization['sidebar']['$get'], 200>
export type SidebarPage = SidebarSnapshot['ungrouped']
export type SidebarRow = SidebarPage['items'][number]
export type FolderSummary = SidebarSnapshot['folders'][number]
export type OrganizationChange = Input<Thread['organization']['$put']>['json']
