import { z } from 'zod'
import {
  CONTEXT_LIMIT_TIERS,
  REASONING_LEVELS,
} from '@feynman-learn-partner/contracts'
const secret = z.string().max(4096).meta({ writeOnly: true })
const optionalText = z.string().trim().min(1).max(256)
const stageModel = z
  .strictObject({
    modelEntryId: z.string().trim().min(1).max(256),
    reasoningLevel: z.enum(REASONING_LEVELS).optional(),
  })
  .transform(({ modelEntryId, reasoningLevel }) => ({
    modelEntryId,
    ...(reasoningLevel && { reasoningLevel }),
  }))
export const workflowModels = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('follow') }),
  z.strictObject({
    mode: z.literal('custom'),
    outline: stageModel,
    document: stageModel,
  }),
])
export const createSchema = z.object({
  providerId: z.string().trim().min(1).max(128),
  providerName: z.string().trim().min(1).max(128),
  baseUrl: z.url().max(2048),
  apiKey: secret.optional(),
  models: z
    .array(
      z.object({
        modelId: z.string().trim().min(1).max(256),
        displayName: optionalText.optional(),
        contextWindow: z.number().int().positive().optional(),
        reasoningLevels: z
          .array(z.enum(REASONING_LEVELS))
          .max(REASONING_LEVELS.length)
          .optional(),
      }),
    )
    .min(1)
    .max(50),
})
export const updateSchema = z.strictObject({
  displayName: optionalText.optional(),
  contextWindow: z.number().int().positive().nullable().optional(),
  apiKey: secret.optional(),
})

export const workspace = z
  .string()
  .regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/)
const apiKey = z
  .string()
  .trim()
  .max(4096)
  .regex(/^[!-~]*$/)
  .meta({ writeOnly: true })
  .optional()

export const speechInput = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal('bailian'),
    apiKey,
    workspaceId: z.string().trim().pipe(workspace).optional(),
  }),
  z.strictObject({
    provider: z.literal('volcengine'),
    apiKey,
  }),
])

export const searchInput = z.object({ apiKey: secret })
export const defaultsInput = z.object({
  modelEntryId: z.string().min(1),
  reasoningLevel: z.enum(REASONING_LEVELS).optional(),
  contextUsageLimit: z.literal(CONTEXT_LIMIT_TIERS).nullable().optional(),
})
const text = z.string()
const level = z.enum(REASONING_LEVELS)
const status = z.enum(['connected', 'untested', 'error'])
export const modelTest = z.discriminatedUnion('success', [
  z.strictObject({ modelId: text, success: z.literal(true) }),
  z.strictObject({ modelId: text, success: z.literal(false), error: text }),
])
const presetModel = z.strictObject({
  family: text.optional(),
  tools: z.boolean().optional(),
  structuredOutput: z.boolean().optional(),
  id: text,
  displayName: text.optional(),
  contextWindow: z.number().optional(),
  reasoningLevels: z.array(level).optional(),
  defaultReasoningLevel: level.optional(),
})
const preset = z.strictObject({
  requiresWorkspace: z.boolean().optional(),
  id: text,
  displayName: text,
  shortName: text,
  baseUrl: text,
  apiKeyUrl: text,
  enabled: z.boolean(),
  models: z.array(presetModel),
})
const provider = {
  id: text,
  providerId: text,
  providerName: text,
  baseUrl: text,
}
const testStatus = {
  status,
  lastTestedAt: text.optional(),
  lastError: text.optional(),
}
const entry = z.strictObject({
  ...provider,
  connectionId: text,
  modelId: text,
  displayName: text.optional(),
  contextWindow: z.number().optional(),
  reasoningLevels: z.array(level),
  defaultReasoningLevel: level.optional(),
  ...testStatus,
})
const summary = z.strictObject({ ...provider, apiKeyConfigured: z.boolean() })
const snapshot = z.strictObject({
  workflowModels,
  models: z.array(entry),
  connections: z.array(summary),
  webSearch: z.strictObject({
    provider: z.literal('deepseek'),
    apiKeyConfigured: z.boolean(),
    ...testStatus,
  }),
  conversationDefaults: z.strictObject({
    modelEntryId: text.nullable(),
    reasoningLevel: level.nullable(),
    contextUsageLimit: z.number().nullable(),
  }),
})
const speechProvider = z.enum(['bailian', 'volcengine'])
const speechSummary = {
  status: status.optional(),
  lastTestedAt: text.nullable().optional(),
  lastError: text.nullable().optional(),
  displayName: text,
  modelLabel: text,
  apiKeyUrl: text,
  docsUrl: text,
  configured: z.boolean(),
}
export const speechView = z.strictObject({
  version: z.number(),
  active: speechProvider.nullable(),
  providers: z.array(
    z.discriminatedUnion('provider', [
      z.strictObject({
        ...speechSummary,
        provider: z.literal('bailian'),
        workspaceId: text.nullable(),
      }),
      z.strictObject({ ...speechSummary, provider: z.literal('volcengine') }),
    ]),
  ),
})
const searchProvider = z.enum(['bailian', 'volcengine', 'deepseek'])
export const settingsView = snapshot.extend({
  providerPresets: z.array(preset),
  version: z.number(),
  speechSettings: speechView,
  searchSettings: z.strictObject({
    active: searchProvider.nullable(),
    providers: z.array(
      z.strictObject({
        provider: searchProvider,
        configured: z.boolean(),
        status,
        lastTestedAt: text.nullable(),
        lastError: text.nullable(),
      }),
    ),
  }),
  reusableConnections: z.array(
    z.strictObject({
      connectionId: text,
      workspaceId: text,
      provider: z.literal('bailian'),
      services: z.array(z.enum(['speech', 'models', 'webSearch'])),
    }),
  ),
})
export type ModelTestResult = z.output<typeof modelTest>
export type SettingsSnapshot = z.output<typeof snapshot>
export type SettingsResponse = z.output<typeof settingsView>
export type SpeechSettingsResponse = z.output<typeof speechView>
export type ModelEntry = z.output<typeof entry>
export type ProviderPreset = z.output<typeof preset>
export type SpeechProvider = z.output<typeof speechProvider>
export type WorkflowModels = z.output<typeof workflowModels>
export type WorkflowStageModel = z.output<typeof stageModel>
export type CreateModelsInput = z.output<typeof createSchema>
export type SaveConversationDefaultsInput = z.output<typeof defaultsInput>
export type UpdateModelInput = z.output<typeof updateSchema>

export type SaveSpeechInput = z.input<typeof speechInput>

const keyInput = z.string().trim().min(1).max(4096).meta({ writeOnly: true })
const reference = z.strictObject({ connectionId: z.string().min(1).max(128) })
export const sharedSource = z.union([
  reference,
  z.strictObject({
    workspaceId: workspace,
    apiKey: keyInput.refine(k => !/^sk-sp-/i.test(k)),
  }),
])
const ownSource = z.strictObject({ apiKey: keyInput })
const batch = {
  modelIds: z.array(z.string().min(1).max(256)).max(50),
  speech: z.boolean(),
  webSearch: z.boolean(),
}
export const connectServicesInput = z
  .discriminatedUnion('provider', [
    z.strictObject({
      ...batch,
      provider: z.literal('bailian'),
      credentials: z.strictObject({ shared: sharedSource }),
    }),
    z.strictObject({
      ...batch,
      provider: z.literal('volcengine'),
      credentials: z.strictObject({
        models: z.union([reference, ownSource]).optional(),
        speech: z
          .union([
            ownSource,
            z.strictObject({ connectionId: z.literal('speech:volcengine') }),
          ])
          .optional(),
        webSearch: z
          .union([
            ownSource,
            z.strictObject({ connectionId: z.literal('webSearch:volcengine') }),
          ])
          .optional(),
      }),
    }),
  ])
  .refine(
    v =>
      !!(v.modelIds.length || v.speech || v.webSearch) &&
      (v.provider === 'bailian' ||
        (!!v.modelIds.length === !!v.credentials.models &&
          v.speech === !!v.credentials.speech &&
          v.webSearch === !!v.credentials.webSearch)),
  )
const probe = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), errorCode: text }),
])
export const serviceResult = z.strictObject({
  service: z.enum(['models', 'speech', 'webSearch']),
  modelId: text.optional(),
  status: z.enum(['saved', 'failed', 'skipped']),
  autoSelected: z.boolean(),
  errorCode: text.optional(),
  steps: z.strictObject({ search: probe, fetch: probe }).optional(),
})
export const connectServicesResponse = z.strictObject({
  settings: settingsView,
  results: z.array(serviceResult),
})
export type ConnectServicesInput = z.output<typeof connectServicesInput>
export type ConnectServicesResult = z.output<typeof connectServicesResponse>
export type ServiceResult = z.output<typeof serviceResult>

const serviceTarget = {
  service: z.enum(['speech', 'webSearch']),
  provider: z.enum(['bailian', 'volcengine', 'deepseek']),
}
const connectionTarget = {
  service: z.literal('models'),
  connectionId: text.min(1),
}
export const manageServiceInput = z.union([
  z.strictObject({ ...serviceTarget, action: z.enum(['switch', 'retest']) }),
  z.strictObject({
    ...serviceTarget,
    action: z.enum(['add', 'replace']),
    credential: z.union([sharedSource, ownSource]),
  }),
  z.strictObject({ ...connectionTarget, action: z.literal('retest') }),
  z.strictObject({
    ...connectionTarget,
    action: z.literal('replace'),
    apiKey: keyInput,
    confirmedModelIds: z.array(text.min(1)).min(1),
  }),
])
export type ManageServiceInput = z.output<typeof manageServiceInput>
