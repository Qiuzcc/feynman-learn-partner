import { getConversationTitlePreview } from '@feynman-learn-partner/contracts'
import { handleChatStream, type ChatStreamHandlerParams } from '@mastra/ai-sdk'
import { RequestContext } from '@mastra/core/request-context'
import type { MemoryConfigInternal } from '@mastra/core/memory'
import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import { DEFAULT_CONTEXT_USAGE_LIMIT } from '@feynman-learn-partner/contracts'
import { createUIMessageStreamResponse, type UIMessage } from 'ai'
import type { Context } from 'hono'
import { z } from 'zod'

import {
  ConversationConfigurationError,
  ConversationNotFoundError,
  ConversationValidationError,
  type ConversationMemory,
} from '../server/conversation-service'
import {
  LatestUserEditError,
  replaceLatestUserMessage,
} from '../server/latest-user-edit'
import {
  ThreadMutationConflictError,
  acquireThreadMutation,
  withStreamFinally,
} from '../server/thread-mutation-guard'
import type { SettingsService } from '../server/settings-service'
import { ContextService } from '../server/context-service'
import { ObservationalMemoryRebuildError } from '../server/observational-memory-maintenance'
import type { ConversationRuntimeConfig } from '../server/settings-types'
import {
  RUNTIME_API_KEY_CONTEXT_KEY,
  RUNTIME_CONFIG_CONTEXT_KEY,
  toMemoryOptions,
  toReasoningProviderOptions,
} from './model-registry'
import { withProactiveCompaction } from './context-usage-fallback'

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
  replaceFromMessageId: z.string().min(1).optional(),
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
      .filter(part => part.type === 'text' && typeof part.text === 'string')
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
  if (
    error instanceof ThreadMutationConflictError ||
    error instanceof LatestUserEditError
  ) {
    return c.json({ error: error.message, code: error.code }, 409)
  }
  if (error instanceof ObservationalMemoryRebuildError) {
    return c.json({ error: error.message, code: error.code }, 500)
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
      let release: (() => void) | undefined
      try {
        const body = await parseRequest(c)
        const releaseMutation = acquireThreadMutation(body.memory.thread)
        const abortSignal = c.req.raw.signal
        const onAbort = () => releaseMutation()
        abortSignal.addEventListener('abort', onAbort, { once: true })
        release = () => {
          abortSignal.removeEventListener('abort', onAbort)
          releaseMutation()
        }
        if (abortSignal.aborted) onAbort()
        const memory = await getMemory()
        const contextService = new ContextService(memory)
        let thread = await memory.getThreadById({
          threadId: body.memory.thread,
          resourceId: body.memory.resource,
        })
        if (!thread || thread.resourceId !== body.memory.resource) {
          throw new ConversationNotFoundError()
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

        if (body.replaceFromMessageId) {
          const newMessage = body.messages.at(-1)
          if (!newMessage || newMessage.role !== 'user') {
            throw new ConversationValidationError(
              'Edited message must be a user message',
            )
          }
          await replaceLatestUserMessage({
            memory,
            resourceId: body.memory.resource,
            threadId: body.memory.thread,
            replaceFromMessageId: body.replaceFromMessageId,
            newMessage: newMessage as unknown as UIMessage,
          })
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

        const requestContext = new RequestContext()
        requestContext.set(RUNTIME_CONFIG_CONTEXT_KEY, runtimeConfig)
        requestContext.set(RUNTIME_API_KEY_CONTEXT_KEY, apiKey)

        const providerOptions = toReasoningProviderOptions(runtimeConfig)
        const steps: Array<{ usage: unknown; modelId?: string }> = []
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
        const messageCreatedAt = new Date().toISOString()
        const stream = await handleChatStream({
          mastra,
          agentId: c.req.param('agentId') ?? '',
          version: 'v7',
          params,
          messageMetadata: ({ part }) => {
            if (part.type === 'start') {
              return { createdAt: messageCreatedAt }
            }
            if (part.type === 'finish-step') {
              steps.push({
                usage: part.usage,
                ...(part.response.modelId
                  ? { modelId: part.response.modelId }
                  : {}),
              })
              return undefined
            }
            if (part.type === 'finish') {
              return { usage: part.totalUsage, steps: [...steps] }
            }
            return undefined
          },
        })
        const streamWithFallback = withProactiveCompaction(stream, {
          threshold:
            runtimeConfig.contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT,
          shouldCompact: async () => {
            const usage = await contextService.usage(
              body.memory.resource,
              body.memory.thread,
            )
            return !usage.isCompacting && usage.canCompact
          },
          compact: async () => {
            await contextService.compact(
              body.memory.resource,
              body.memory.thread,
              requestContext,
            )
          },
        })
        return createUIMessageStreamResponse({
          stream: withStreamFinally(streamWithFallback, release),
        })
      } catch (error) {
        release?.()
        return errorResponse(c, error)
      }
    },
  })
}
