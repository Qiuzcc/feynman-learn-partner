import type { UIMessage } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConversationMemory } from '../server/conversation-service'
import type { SettingsService } from '../server/settings-service'
import type { ConversationRuntimeConfig } from '../server/settings-types'
import { createChatRoute } from './chat-route'
import {
  RUNTIME_API_KEY_CONTEXT_KEY,
  RUNTIME_CONFIG_CONTEXT_KEY,
} from './model-registry'

const { handleChatStream, mastra } = vi.hoisted(() => ({
  handleChatStream: vi.fn(),
  mastra: { id: 'test-mastra' },
}))

vi.mock('@mastra/ai-sdk', async importOriginal => ({
  ...(await importOriginal<typeof import('@mastra/ai-sdk')>()),
  handleChatStream,
}))
vi.mock('./index', () => ({ mastra }))

const runtimeConfig: ConversationRuntimeConfig = {
  modelEntryId: 'model-1',
  connectionId: 'connection-1',
  providerId: 'openai-compatible',
  providerName: 'DeepSeek',
  baseUrl: 'https://api.example.com/v1',
  modelId: 'deepseek-chat',
  reasoningLevel: 'deep',
  contextUsageLimit: 400_000,
}

const messages: UIMessage[] = [
  {
    id: 'message-1',
    role: 'user',
    parts: [{ type: 'text', text: 'Hello' }],
  },
]

function thread(config: unknown = runtimeConfig) {
  return {
    id: 'thread-1',
    resourceId: 'resource-1',
    title: 'Existing title',
    metadata: config === undefined ? {} : { runtimeConfig: config },
  }
}

function setup(config: unknown = runtimeConfig) {
  const initial = thread(config)
  const getThreadById = vi.fn().mockResolvedValue(initial)
  const updateThread = vi.fn(async input => ({
    ...initial,
    ...input,
    metadata: { ...initial.metadata, ...input.metadata },
  }))
  const memory = {
    getThreadById,
    updateThread,
  } as unknown as ConversationMemory
  const getConnectionApiKey = vi.fn().mockResolvedValue('current-secret-key')
  const settings = { getConnectionApiKey } as unknown as SettingsService
  const route = createChatRoute(async () => memory, settings)
  return { route, getThreadById, updateThread, getConnectionApiKey }
}

async function request(
  route: ReturnType<typeof createChatRoute>,
  body = {
    messages,
    memory: { resource: 'resource-1', thread: 'thread-1' },
  },
) {
  if (!('handler' in route)) throw new Error('Expected a Hono route handler')
  const { Hono } = await import('hono')
  const app = new Hono()
  app.on(['POST'], route.path, route.handler as never)
  return app.request('/chat/personalAssistant', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  handleChatStream.mockResolvedValue(
    new ReadableStream({
      start(controller) {
        controller.enqueue({ type: 'start', messageId: 'message-1' })
        controller.close()
      },
    }),
  )
})

describe('chat route runtime settings', () => {
  it('injects the snapshot and current API key into separate RequestContext keys', async () => {
    const { route, getThreadById, getConnectionApiKey } = setup()

    const response = await request(route)

    expect(response.status).toBe(200)
    expect(getThreadById).toHaveBeenCalledWith({
      threadId: 'thread-1',
      resourceId: 'resource-1',
    })
    expect(getConnectionApiKey).toHaveBeenCalledWith('connection-1')
    const options = handleChatStream.mock.calls[0]?.[0]
    expect(options).toMatchObject({
      mastra,
      agentId: 'personalAssistant',
      version: 'v7',
    })
    const params = options.params
    const { requestContext, ...paramsOutsideContext } = params
    expect(requestContext.get(RUNTIME_CONFIG_CONTEXT_KEY)).toEqual(
      runtimeConfig,
    )
    expect(requestContext.get(RUNTIME_API_KEY_CONTEXT_KEY)).toBe(
      'current-secret-key',
    )
    expect(JSON.stringify(paramsOutsideContext)).not.toContain(
      'current-secret-key',
    )
    expect(params.memory.options.observationalMemory.messageTokens).toBe(
      400_000,
    )
    expect(params.memory).toEqual({
      resource: 'resource-1',
      thread: 'thread-1',
      options: { observationalMemory: { messageTokens: 400_000 } },
    })
  })

  it('passes reasoning effort for provider models', async () => {
    const { route } = setup()

    await request(route)

    expect(handleChatStream.mock.calls[0]?.[0].params.providerOptions).toEqual({
      openaiCompatible: { reasoningEffort: 'high' },
    })
  })

  it('does not pass reasoning options for custom models', async () => {
    const { route } = setup({
      ...runtimeConfig,
      providerId: 'custom',
      reasoningLevel: undefined,
    })

    await request(route)

    const params = handleChatStream.mock.calls[0]?.[0].params
    expect(params.providerOptions).toBeUndefined()
  })

  it('returns 404 when the thread does not exist', async () => {
    const { route, getThreadById, getConnectionApiKey } = setup()
    getThreadById.mockResolvedValue(null)

    const response = await request(route)

    expect(response.status).toBe(404)
    expect(getConnectionApiKey).not.toHaveBeenCalled()
    expect(handleChatStream).not.toHaveBeenCalled()
  })

  it('returns 404 when the thread belongs to another resource', async () => {
    const { route, getThreadById, getConnectionApiKey } = setup()
    getThreadById.mockResolvedValue({
      ...thread(),
      resourceId: 'resource-other',
    })

    const response = await request(route)

    expect(response.status).toBe(404)
    expect(getConnectionApiKey).not.toHaveBeenCalled()
    expect(handleChatStream).not.toHaveBeenCalled()
  })

  it('returns 409 when the current connection API key is missing', async () => {
    const { route, getThreadById, updateThread, getConnectionApiKey } = setup()
    getThreadById.mockResolvedValue({ ...thread(), title: '' })
    getConnectionApiKey.mockResolvedValue(null)

    const response = await request(route)

    expect(response.status).toBe(409)
    expect(updateThread).not.toHaveBeenCalled()
    expect(handleChatStream).not.toHaveBeenCalled()
  })

  it('returns 409 when the thread has no runtime config', async () => {
    const { route, getThreadById, getConnectionApiKey } = setup()
    getThreadById.mockResolvedValue({
      id: 'thread-1',
      resourceId: 'resource-1',
      title: 'Existing title',
      metadata: {},
    })

    const response = await request(route)

    expect(response.status).toBe(409)
    expect(getConnectionApiKey).not.toHaveBeenCalled()
    expect(handleChatStream).not.toHaveBeenCalled()
  })
})
