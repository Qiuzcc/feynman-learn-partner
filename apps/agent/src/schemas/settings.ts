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
export const settingsView = snapshot.extend({
  providerPresets: z.array(preset),
  version: z.number(),
})
const speechProvider = z.enum(['bailian', 'volcengine'])
const speechSummary = {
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
