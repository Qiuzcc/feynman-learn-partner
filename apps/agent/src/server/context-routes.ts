import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import type { Context } from 'hono'
import { z } from 'zod'

import {
  ContextService,
  ContextUnavailableError,
  type ContextMemory,
} from './context-service'
import {
  ConversationNotFoundError,
  ConversationValidationError,
} from './conversation-service'

const resourceIdSchema = z
  .string({ error: 'resourceId is required' })
  .trim()
  .min(1, 'resourceId is required')
  .max(128)
const threadIdSchema = z
  .string({ error: 'threadId is required' })
  .trim()
  .min(1, 'threadId is required')
  .max(128)
const compactBodySchema = z.object({
  resourceId: resourceIdSchema,
  threadId: threadIdSchema,
})

type GetMemory = () => Promise<ContextMemory>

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

function errorResponse(c: Context, error: unknown): Response {
  if (error instanceof ConversationValidationError) {
    return c.json({ error: error.message }, 400)
  }
  if (error instanceof ConversationNotFoundError) {
    return c.json({ error: error.message }, 404)
  }
  if (error instanceof ContextUnavailableError) {
    return c.json({ error: error.message }, 503)
  }
  return c.json({ error: 'Internal server error' }, 500)
}

function handle(
  getMemory: GetMemory,
  operation: (service: ContextService, c: Context) => Promise<Response>,
) {
  return async (c: Context): Promise<Response> => {
    try {
      const service = new ContextService(await getMemory())
      return await operation(service, c)
    } catch (error) {
      return errorResponse(c, error)
    }
  }
}

export function createContextRoutes(getMemory: GetMemory): ApiRoute[] {
  return [
    registerApiRoute('/context/usage', {
      method: 'GET',
      handler: handle(getMemory, async (service, c) => {
        const resourceId = parseWith(
          resourceIdSchema,
          c.req.query('resourceId'),
        )
        const threadId = parseWith(threadIdSchema, c.req.query('threadId'))
        return c.json({ usage: await service.usage(resourceId, threadId) })
      }),
    }),
    registerApiRoute('/context/compact', {
      method: 'POST',
      handler: handle(getMemory, async (service, c) => {
        const body = parseWith(compactBodySchema, await parseJson(c))
        return c.json(await service.compact(body.resourceId, body.threadId))
      }),
    }),
  ]
}
