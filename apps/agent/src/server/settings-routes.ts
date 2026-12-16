import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import type { Context } from 'hono'
import { z } from 'zod'

import {
  SettingsConflictError,
  SettingsConnectionError,
  SettingsService,
  SettingsValidationError,
} from './settings-service'
import type {
  CreateModelInput,
  CreateModelsInput,
  SaveConversationDefaultsInput,
  UpdateModelInput,
} from '@feynman-learn-partner/contracts'
import { CONTEXT_LIMIT_TIERS } from './settings-types'

const optionalText = z.string().trim().min(1).max(256)
const reasoningLevelsSchema = z
  .array(z.enum(['off', 'standard', 'deep']))
  .max(3)
const createModelsSchema = z.object({
  providerId: z.string().trim().min(1).max(128),
  providerName: z.string().trim().min(1).max(128),
  baseUrl: z.url().max(2048),
  apiKey: z.string().max(4096).optional(),
  models: z
    .array(
      z.object({
        modelId: z.string().trim().min(1).max(256),
        displayName: optionalText.optional(),
        contextWindow: z.number().int().positive().optional(),
        reasoningLevels: reasoningLevelsSchema.optional(),
      }),
    )
    .min(1)
    .max(50),
})
const updateModelSchema = z.object({
  displayName: optionalText.optional(),
  contextWindow: z.number().int().positive().nullable().optional(),
  reasoningLevels: reasoningLevelsSchema.optional(),
  apiKey: z.string().max(4096).optional(),
})
const webSearchSchema = z.object({
  // Blank is valid when retesting an already configured key.
  apiKey: z.string().max(4096),
})
const conversationDefaultsSchema = z.object({
  modelEntryId: z.string().trim().min(1).max(128),
  reasoningLevel: z.enum(['off', 'standard', 'deep']).optional(),
  contextUsageLimit: z
    .union([
      z.literal(null),
      z.literal(CONTEXT_LIMIT_TIERS[0]),
      z.literal(CONTEXT_LIMIT_TIERS[1]),
      z.literal(CONTEXT_LIMIT_TIERS[2]),
    ])
    .optional(),
})

function parseWith<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new SettingsValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid request',
    )
  }
  return parsed.data
}

async function parseJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    throw new SettingsValidationError('Invalid JSON body')
  }
}

function errorResponse(c: Context, error: unknown): Response {
  if (error instanceof SettingsValidationError) {
    return c.json({ error: error.message }, 400)
  }
  if (error instanceof SettingsConnectionError) {
    return c.json(
      {
        error: error.message,
        ...(error.results ? { results: error.results } : {}),
      },
      502,
    )
  }
  if (error instanceof SettingsConflictError) {
    return c.json({ error: error.message }, 409)
  }
  return c.json({ error: 'Internal server error' }, 500)
}

export function createSettingsRoutes(service: SettingsService): ApiRoute[] {
  const route =
    (
      operation: (c: Context) => Promise<Response>,
    ): ((c: Context) => Promise<Response>) =>
    async c => {
      try {
        return await operation(c)
      } catch (error) {
        return errorResponse(c, error)
      }
    }

  return [
    registerApiRoute('/settings', {
      method: 'GET',
      handler: route(async c => c.json(await service.getSettings())),
    }),
    registerApiRoute('/settings/models', {
      method: 'POST',
      handler: route(async c => {
        const body = parseWith(createModelsSchema, await parseJson(c))
        const models = body.models.map(model => {
          const input: CreateModelInput = { modelId: model.modelId }
          if (model.displayName !== undefined)
            input.displayName = model.displayName
          if (model.contextWindow !== undefined)
            input.contextWindow = model.contextWindow
          if (model.reasoningLevels !== undefined)
            input.reasoningLevels = model.reasoningLevels
          return input
        })
        const input: CreateModelsInput = {
          providerId: body.providerId,
          providerName: body.providerName,
          baseUrl: body.baseUrl,
          models,
        }
        if (body.apiKey !== undefined) input.apiKey = body.apiKey
        return c.json(await service.createModels(input))
      }),
    }),
    registerApiRoute('/settings/models/:id', {
      method: 'PUT',
      handler: route(async c => {
        const id = parseWith(
          z.string().trim().min(1).max(128),
          c.req.param('id'),
        )
        const body = parseWith(updateModelSchema, await parseJson(c))
        const input: UpdateModelInput = {}
        if (body.displayName !== undefined) input.displayName = body.displayName
        if (body.contextWindow !== undefined)
          input.contextWindow = body.contextWindow
        if (body.reasoningLevels !== undefined)
          input.reasoningLevels = body.reasoningLevels
        if (body.apiKey !== undefined) input.apiKey = body.apiKey
        return c.json(await service.updateModel(id, input))
      }),
    }),
    registerApiRoute('/settings/models/:id', {
      method: 'DELETE',
      handler: route(async c => {
        const id = parseWith(
          z.string().trim().min(1).max(128),
          c.req.param('id'),
        )
        return c.json(await service.deleteModel(id))
      }),
    }),
    registerApiRoute('/settings/web-search', {
      method: 'PUT',
      handler: route(async c => {
        const body = parseWith(webSearchSchema, await parseJson(c))
        return c.json(await service.saveWebSearch(body.apiKey))
      }),
    }),
    registerApiRoute('/settings/conversation-defaults', {
      method: 'PUT',
      handler: route(async c => {
        const body = parseWith(conversationDefaultsSchema, await parseJson(c))
        const input: SaveConversationDefaultsInput = {
          modelEntryId: body.modelEntryId,
        }
        if (body.reasoningLevel !== undefined)
          input.reasoningLevel = body.reasoningLevel
        if (body.contextUsageLimit !== undefined)
          input.contextUsageLimit = body.contextUsageLimit
        return c.json(await service.saveConversationDefaults(input))
      }),
    }),
  ]
}
