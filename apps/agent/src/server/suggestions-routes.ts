import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import type { Context } from 'hono'
import { z } from 'zod'

import {
  ConversationConfigurationError,
  ConversationNotFoundError,
  ConversationValidationError,
  type ConversationMemory,
} from './conversation-service'
import type { SettingsService } from './settings-service'
import type { ConversationRuntimeConfig } from './settings-types'
import { generateWelcomeSuggestions } from './suggestions-service'

const requestSchema = z.object({
  resourceId: z.string().trim().min(1).max(128),
  threadId: z.string().trim().min(1).max(128).optional(),
})

const runtimeConfigSchema = z.object({
  connectionId: z.string().min(1),
})

export type SuggestionMemory = ConversationMemory & {
  getWorkingMemory(args: {
    threadId: string
    resourceId: string
  }): Promise<string | null>
}

type SuggestionRouteOptions = {
  getMemory: () => Promise<SuggestionMemory>
  getSettings: SettingsService
  generate?: typeof generateWelcomeSuggestions
}

async function parseRequest(c: Context) {
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    throw new ConversationValidationError('Invalid JSON body')
  }
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) {
    throw new ConversationValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid request',
    )
  }
  return parsed.data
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
  return c.json({ error: 'Internal server error' }, 500)
}

export function createSuggestionRoutes({
  getMemory,
  getSettings,
  generate = generateWelcomeSuggestions,
}: SuggestionRouteOptions): ApiRoute[] {
  return [
    registerApiRoute('/suggestions/welcome', {
      method: 'POST',
      handler: async (c: Context): Promise<Response> => {
        try {
          const body = await parseRequest(c)
          const memory = await getMemory()
          let runtimeConfig: ConversationRuntimeConfig

          if (body.threadId) {
            const thread = await memory.getThreadById({
              threadId: body.threadId,
            })
            if (!thread || thread.resourceId !== body.resourceId) {
              throw new ConversationNotFoundError()
            }
            const metadataConfig = thread.metadata?.runtimeConfig
            const parsedConfig = runtimeConfigSchema.safeParse(metadataConfig)
            if (!parsedConfig.success)
              throw new ConversationConfigurationError()
            runtimeConfig = metadataConfig as ConversationRuntimeConfig
          } else {
            runtimeConfig = await getSettings.getConversationRuntimeConfig()
          }

          const apiKey = await getSettings.getConnectionApiKey(
            runtimeConfig.connectionId,
          )
          if (!apiKey) throw new ConversationConfigurationError()

          const workingMemory = await memory.getWorkingMemory({
            threadId: body.threadId ?? 'welcome-suggestions',
            resourceId: body.resourceId,
          })
          const suggestions = await generate({
            runtimeConfig,
            apiKey,
            workingMemory,
            signal: AbortSignal.any([
              c.req.raw.signal,
              AbortSignal.timeout(10_000),
            ]),
          })

          return c.json({ suggestions })
        } catch (error) {
          return errorResponse(c, error)
        }
      },
    }),
  ]
}
