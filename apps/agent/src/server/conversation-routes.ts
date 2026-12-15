import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import type { Context } from 'hono'
import { z } from 'zod'

import {
  ConversationConfigurationError,
  ConversationNotFoundError,
  ConversationService,
  ConversationValidationError,
  type ConversationMemory,
  type ConversationSettingsProvider,
} from './conversation-service'
import { ObservationalMemoryRebuildError } from './observational-memory-maintenance'

const resourceIdSchema = z
  .string()
  .trim()
  .min(1, 'resourceId is required')
  .max(128)
const modelConfigSchema = z.object({
  modelEntryId: z.string().min(1),
  reasoningLevel: z.enum(['off', 'standard', 'deep']).optional(),
  contextUsageLimit: z.number().nullable(),
})
const createBodySchema = z.object({
  resourceId: resourceIdSchema,
  modelConfig: modelConfigSchema.optional(),
})
const updateModelConfigBodySchema = modelConfigSchema.extend({
  resourceId: resourceIdSchema,
})
const renameBodySchema = z.object({
  resourceId: resourceIdSchema,
  title: z.string(),
})
const forkBodySchema = z.object({
  resourceId: resourceIdSchema,
  messageId: z.string().min(1),
})
const messagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  before: z
    .string()
    .refine(
      value => !Number.isNaN(Date.parse(value)),
      'before must be an ISO timestamp',
    )
    .optional(),
})

type GetMemory = () => Promise<ConversationMemory>
type GetSettings = () => ConversationSettingsProvider

function parseWith<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new ConversationValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid request',
    )
  }
  return parsed.data
}

async function parseJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    throw new ConversationValidationError('Invalid JSON body')
  }
}

function queryResourceId(c: Context): string {
  return parseWith(resourceIdSchema, c.req.query('resourceId'))
}

function pathThreadId(c: Context): string {
  return c.req.param('threadId') ?? ''
}

function errorResponse(c: Context, error: unknown): Response {
  if (error instanceof ConversationValidationError) {
    return c.json({ error: error.message }, 400)
  }
  if (error instanceof ConversationNotFoundError) {
    return c.json({ error: error.message }, 404)
  }
  if (error instanceof ConversationConfigurationError) {
    return c.json({ error: error.message }, 409)
  }
  if (error instanceof ObservationalMemoryRebuildError) {
    return c.json({ error: error.message, code: error.code }, 500)
  }
  return c.json({ error: 'Internal server error' }, 500)
}

function handle(
  getMemory: GetMemory,
  getSettings: GetSettings,
  operation: (service: ConversationService, c: Context) => Promise<Response>,
) {
  return async (c: Context): Promise<Response> => {
    try {
      const service = new ConversationService(await getMemory(), getSettings())
      return await operation(service, c)
    } catch (error) {
      return errorResponse(c, error)
    }
  }
}

export function createConversationRoutes(
  getMemory: GetMemory,
  getSettings: GetSettings,
): ApiRoute[] {
  return [
    registerApiRoute('/conversations', {
      method: 'GET',
      handler: handle(getMemory, getSettings, async (service, c) =>
        c.json({ conversations: await service.list(queryResourceId(c)) }),
      ),
    }),
    registerApiRoute('/conversations', {
      method: 'POST',
      handler: handle(getMemory, getSettings, async (service, c) => {
        const body = parseWith(createBodySchema, await parseJson(c))
        return c.json(
          {
            conversation: await service.create(
              body.resourceId,
              body.modelConfig
                ? {
                    modelEntryId: body.modelConfig.modelEntryId,
                    ...(body.modelConfig.reasoningLevel
                      ? { reasoningLevel: body.modelConfig.reasoningLevel }
                      : {}),
                    contextUsageLimit: body.modelConfig.contextUsageLimit,
                  }
                : undefined,
            ),
          },
          201,
        )
      }),
    }),
    registerApiRoute('/conversations/:threadId', {
      method: 'GET',
      handler: handle(getMemory, getSettings, async (service, c) =>
        c.json({
          conversation: await service.get(queryResourceId(c), pathThreadId(c)),
        }),
      ),
    }),
    registerApiRoute('/conversations/:threadId/messages', {
      method: 'GET',
      handler: handle(getMemory, getSettings, async (service, c) => {
        const query = parseWith(messagesQuerySchema, {
          limit: c.req.query('limit'),
          before: c.req.query('before'),
        })
        return c.json(
          await service.messages(queryResourceId(c), pathThreadId(c), {
            ...(query.limit === undefined ? {} : { limit: query.limit }),
            ...(query.before === undefined
              ? {}
              : { before: new Date(query.before) }),
          }),
        )
      }),
    }),
    registerApiRoute('/conversations/:threadId/forks', {
      method: 'POST',
      handler: handle(getMemory, getSettings, async (service, c) => {
        const body = parseWith(forkBodySchema, await parseJson(c))
        return c.json(
          await service.fork(body.resourceId, pathThreadId(c), body.messageId),
        )
      }),
    }),
    registerApiRoute('/conversations/:threadId/model-config', {
      method: 'PUT',
      handler: handle(getMemory, getSettings, async (service, c) => {
        const body = parseWith(updateModelConfigBodySchema, await parseJson(c))
        return c.json({
          conversation: await service.updateModelConfig(
            body.resourceId,
            pathThreadId(c),
            {
              modelEntryId: body.modelEntryId,
              ...(body.reasoningLevel
                ? { reasoningLevel: body.reasoningLevel }
                : {}),
              contextUsageLimit: body.contextUsageLimit,
            },
          ),
        })
      }),
    }),
    registerApiRoute('/conversations/:threadId', {
      method: 'PATCH',
      handler: handle(getMemory, getSettings, async (service, c) => {
        const body = parseWith(renameBodySchema, await parseJson(c))
        return c.json({
          conversation: await service.rename(
            body.resourceId,
            pathThreadId(c),
            body.title,
          ),
        })
      }),
    }),
    registerApiRoute('/conversations/:threadId', {
      method: 'DELETE',
      handler: handle(getMemory, getSettings, async (service, c) => {
        await service.delete(queryResourceId(c), pathThreadId(c))
        return c.body(null, 204)
      }),
    }),
  ]
}
