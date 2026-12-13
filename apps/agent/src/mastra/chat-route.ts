import { getConversationTitlePreview } from '@mastra-demo/contracts'
import { handleChatStream, type ChatStreamHandlerParams } from '@mastra/ai-sdk'
import { RequestContext } from '@mastra/core/request-context'
import type { MemoryConfigInternal } from '@mastra/core/memory'
import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import { createUIMessageStreamResponse } from 'ai'
import type { Context } from 'hono'
import { z } from 'zod'

import {
  ConversationConfigurationError,
  ConversationNotFoundError,
  ConversationValidationError,
  type ConversationMemory,
} from '../server/conversation-service'
import type { SettingsService } from '../server/settings-service'
import type { ConversationRuntimeConfig } from '../server/settings-types'
import {
  RUNTIME_API_KEY_CONTEXT_KEY,
  RUNTIME_CONFIG_CONTEXT_KEY,
  toMemoryOptions,
  toReasoningProviderOptions,
} from './model-registry'

const requestSchema = z.object({
  messages: z.array(
    z
      .object({
        id: z.string(),
        role: z.enum(['system', 'user', 'assistant']),
        parts: z.array(z.record(z.string(), z.unknown())),
      })
      .passthrough(),
  ),
  memory: z.object({
    resource: z.string().min(1),
    thread: z.string().min(1),
    options: z.record(z.string(), z.unknown()).optional(),
  }),
})

const runtimeConfigSchema = z.object({
  connectionId: z.string().min(1),
})

async function parseRequest(
  c: Context,
): Promise<z.infer<typeof requestSchema>> {
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    throw new ConversationValidationError('Invalid JSON body')
  }
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) {
    throw new ConversationValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid chat request',
    )
  }
  return parsed.data
}

function firstUserText(
  messages: z.infer<typeof requestSchema>['messages'],
): string | null {
  for (const message of messages) {
    if (message.role !== 'user') continue
    const text = message.parts
      .filter(
        part => part.type === 'text' && typeof part.text === 'string',
      )
      .map(part => part.text)
      .join('')
      .trim()
    if (text) return text
  }
  return null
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

export function createChatRoute(
  getMemory: () => Promise<ConversationMemory>,
  getSettings: SettingsService,
): ApiRoute {
  return registerApiRoute('/chat/:agentId', {
    method: 'POST',
    handler: async (c: Context): Promise<Response> => {
      try {
        const body = await parseRequest(c)
        const memory = await getMemory()
        let thread = await memory.getThreadById({
          threadId: body.memory.thread,
          resourceId: body.memory.resource,
        })
        if (!thread || thread.resourceId !== body.memory.resource) {
          throw new ConversationNotFoundError()
        }

        if (
          !thread.title &&
          thread.metadata?.titleSource !== 'manual' &&
          !thread.metadata?.fallbackTitle
        ) {
          const preview = getConversationTitlePreview(
            firstUserText(body.messages) ?? '',
          )
          if (preview) {
            thread = await memory.updateThread({
              id: thread.id,
              metadata: { ...thread.metadata, fallbackTitle: preview },
            })
          }
        }

        const parsedConfig = runtimeConfigSchema.safeParse(
          thread.metadata?.runtimeConfig,
        )
        if (!parsedConfig.success) {
          throw new ConversationConfigurationError()
        }
        const runtimeConfig = thread.metadata
          ?.runtimeConfig as ConversationRuntimeConfig
        const apiKey = await getSettings.getConnectionApiKey(
          parsedConfig.data.connectionId,
        )
        if (!apiKey) throw new ConversationConfigurationError()

        const requestContext = new RequestContext()
        requestContext.set(RUNTIME_CONFIG_CONTEXT_KEY, runtimeConfig)
        requestContext.set(RUNTIME_API_KEY_CONTEXT_KEY, apiKey)

        const providerOptions = toReasoningProviderOptions(runtimeConfig)
        const params: ChatStreamHandlerParams = {
          messages:
            body.messages as unknown as ChatStreamHandlerParams['messages'],
          requestContext,
          memory: {
            ...body.memory,
            options: {
              ...body.memory.options,
              ...toMemoryOptions(runtimeConfig),
            } as unknown as MemoryConfigInternal,
          },
          ...(providerOptions
            ? {
                providerOptions: providerOptions as NonNullable<
                  ChatStreamHandlerParams['providerOptions']
                >,
              }
            : {}),
        }
        // Resolve lazily to avoid a module initialization cycle with index.ts.
        const { mastra } = await import('./index')
        const stream = await handleChatStream({
          mastra,
          agentId: c.req.param('agentId') ?? '',
          version: 'v7',
          params,
        })
        return createUIMessageStreamResponse({ stream })
      } catch (error) {
        return errorResponse(c, error)
      }
    },
  })
}
