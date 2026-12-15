import { RequestContext } from '@mastra/core/request-context'
import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import type { Context } from 'hono'
import { z } from 'zod'

import {
  RUNTIME_API_KEY_CONTEXT_KEY,
  RUNTIME_CONFIG_CONTEXT_KEY,
} from '../mastra/model-registry'
import {
  ContextService,
  ContextUnavailableError,
  type ContextMemory,
} from './context-service'
import {
  ConversationConfigurationError,
  ConversationNotFoundError,
  ConversationValidationError,
} from './conversation-service'
import type { SettingsService } from './settings-service'
import type { ConversationRuntimeConfig } from './settings-types'
import {
  ThreadMutationConflictError,
  acquireThreadMutation,
} from './thread-mutation-guard'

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
const runtimeConfigSchema = z.object({ connectionId: z.string().min(1) })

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
  if (error instanceof ConversationConfigurationError) {
    return c.json({ error: error.message }, 409)
  }
  if (error instanceof ContextUnavailableError) {
    return c.json({ error: error.message }, 503)
  }
  if (error instanceof ThreadMutationConflictError) {
    return c.json({ error: error.message, code: error.code }, 409)
  }
  return c.json({ error: 'Internal server error' }, 500)
}

async function createRuntimeContext(
  memory: ContextMemory,
  settings: SettingsService,
  resourceId: string,
  threadId: string,
): Promise<RequestContext> {
  const thread = await memory.getThreadById({ threadId })
  if (!thread || thread.resourceId !== resourceId) {
    throw new ConversationNotFoundError()
  }
  const parsed = runtimeConfigSchema.safeParse(thread.metadata?.runtimeConfig)
  if (!parsed.success) throw new ConversationConfigurationError()
  const runtimeConfig = thread.metadata
    ?.runtimeConfig as ConversationRuntimeConfig
  const apiKey = await settings.getConnectionApiKey(parsed.data.connectionId)
  if (!apiKey) throw new ConversationConfigurationError()

  const requestContext = new RequestContext()
  requestContext.set(RUNTIME_CONFIG_CONTEXT_KEY, runtimeConfig)
  requestContext.set(RUNTIME_API_KEY_CONTEXT_KEY, apiKey)
  return requestContext
}

export function createContextRoutes(
  getMemory: GetMemory,
  getSettings: SettingsService,
): ApiRoute[] {
  return [
    registerApiRoute('/context/compact', {
      method: 'POST',
      handler: async (c: Context): Promise<Response> => {
        let release: (() => void) | undefined
        try {
          const body = parseWith(compactBodySchema, await parseJson(c))
          release = acquireThreadMutation(body.threadId)
          const memory = await getMemory()
          const service = new ContextService(memory)
          const requestContext = await createRuntimeContext(
            memory,
            getSettings,
            body.resourceId,
            body.threadId,
          )
          return c.json(
            await service.compact(
              body.resourceId,
              body.threadId,
              requestContext,
            ),
          )
        } catch (error) {
          return errorResponse(c, error)
        } finally {
          release?.()
        }
      },
    }),
  ]
}
