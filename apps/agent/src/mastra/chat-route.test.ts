import type { StorageThreadType } from '@mastra/core/memory'
import { RequestContext } from '@mastra/core/request-context'
import { Hono } from 'hono'
import { uiMessageChunkSchema } from 'ai'
import { describe, expect, it, vi } from 'vitest'

import type { ConversationMemory } from '../server/conversation-service'
import type { SettingsService } from '../server/settings-service'
import { createChatRoute } from './chat-route'

const singleton = vi.hoisted(() => ({ mastra: undefined as unknown }))
vi.mock('./index', () => ({
  get mastra() {
    return singleton.mastra
  },
}))

const RUNTIME_CONFIG = {
  connectionId: 'connection-1',
  providerId: 'custom',
  providerName: 'Custom',
  baseUrl: 'https://api.example.com/v1',
  modelId: 'custom-model',
  contextUsageLimit: 200_000,
}

function sseFrames(body: string): unknown[] {
  return body
    .split('\n')
    .filter(line => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map(line => JSON.parse(line.slice('data: '.length)) as unknown)
}

function makeThread(
  overrides: Partial<StorageThreadType> = {},
): StorageThreadType {
  return {
    id: 'thread-1',
    resourceId: 'resource-1',
    title: '',
    metadata: {
      titleSource: 'auto',
      runtimeConfig: RUNTIME_CONFIG,
      preserved: true,
    },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
}

function installMastra() {
  const fullStream = new ReadableStream({
    start(controller) {
      controller.enqueue({
        type: 'start',
        runId: 'run-1',
        payload: { id: 'run-1' },
      })
      controller.enqueue({
        type: 'tool-call',
        runId: 'run-1',
        payload: {
          toolCallId: 'call-1',
          toolName: 'web-search',
          title: 'Search the web',
          args: { query: 'DeepSeek' },
        },
      })
      controller.enqueue({
        type: 'step-finish',
        runId: 'run-1',
        payload: {
          id: 'step-1',
          metadata: { modelId: 'custom-model' },
          output: {
            usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 },
          },
          stepResult: { reason: 'tool-calls' },
        },
      })
      controller.enqueue({
        type: 'step-finish',
        runId: 'run-1',
        payload: {
          id: 'step-2',
          metadata: { modelId: 'custom-model' },
          output: {
            usage: { inputTokens: 20, outputTokens: 3, totalTokens: 23 },
          },
          stepResult: { reason: 'stop' },
        },
      })
      controller.enqueue({
        type: 'finish',
        runId: 'run-1',
        payload: {
          stepResult: { reason: 'stop' },
          output: {
            usage: { inputTokens: 30, outputTokens: 5, totalTokens: 35 },
          },
        },
      })
      controller.close()
    },
  })
  singleton.mastra = {
    getAgentById: () => ({
      stream: async () => ({ fullStream }),
    }),
    getEditor: () => undefined,
    getLogger: () => undefined,
  }
}

function createApp(memory: ConversationMemory) {
  const settings = {
    getConnectionApiKey: async () => 'current-secret-key',
  } as unknown as SettingsService
  const route = createChatRoute(async () => memory, settings)
  if (!('handler' in route)) throw new Error('Expected a Hono route handler')

  const app = new Hono()
  app.on(['POST'], route.path, route.handler as never)
  return app
}

async function sendChat(
  app: Hono,
  messages: Array<{ id: string; role: 'user' | 'assistant'; parts: unknown[] }>,
) {
  return app.request('/chat/personalAssistant', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages,
      memory: { resource: 'resource-1', thread: 'thread-1' },
    }),
  })
}

describe('chat route', () => {
  it('streams AI SDK v7 UI message chunks with official usage metadata', async () => {
    installMastra()
    const initial = makeThread({
      metadata: {
        titleSource: 'auto',
        runtimeConfig: { ...RUNTIME_CONFIG, contextUsageLimit: 20 },
        preserved: true,
      },
    })
    const observe = vi.fn(async () => ({ observed: true, reflected: false }))
    const getStatus = vi.fn(async () => ({
      pendingTokens: 50,
      threshold: 16,
      effectiveObservationTokensThreshold: 40_000,
      record: {
        observationTokenCount: 0,
        isObserving: false,
        isReflecting: false,
        generationCount: 0,
      },
    }))
    const memory = {
      getThreadById: async () => initial,
      updateThread: vi.fn(async input => ({
        ...initial,
        ...input,
        metadata: { ...initial.metadata, ...input.metadata },
      })),
      omEngine: Promise.resolve({ getStatus, observe }),
    } as unknown as ConversationMemory
    const app = createApp(memory)

    const response = await sendChat(app, [
      {
        id: 'message-user',
        role: 'user',
        parts: [{ type: 'text', text: 'Search DeepSeek' }],
      },
    ])
    const frames = sseFrames(await response.text())
    const chunkSchema = uiMessageChunkSchema()

    expect(response.status).toBe(200)
    expect(frames.length).toBeGreaterThan(0)
    for (const frame of frames) {
      expect((await chunkSchema.validate!(frame)).success).toBe(true)
    }
    expect(frames).toContainEqual(
      expect.objectContaining({
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'web-search',
        title: 'Search the web',
      }),
    )
    const start = frames.find(
      frame =>
        typeof frame === 'object' &&
        frame !== null &&
        'type' in frame &&
        frame.type === 'start',
    )
    expect(start).toMatchObject({
      type: 'start',
      messageMetadata: { createdAt: expect.any(String) },
    })
    const startMetadata = (
      start as
        | { messageMetadata?: { createdAt?: unknown } }
        | undefined
    )?.messageMetadata
    expect(Number.isNaN(Date.parse(String(startMetadata?.createdAt)))).toBe(
      false,
    )
    const finish = frames.find(
      frame =>
        typeof frame === 'object' &&
        frame !== null &&
        'type' in frame &&
        frame.type === 'finish',
    )
    expect(finish).toMatchObject({
      type: 'finish',
      messageMetadata: {
        usage: expect.objectContaining({
          inputTokens: 30,
          outputTokens: 5,
          totalTokens: 35,
        }),
        steps: [
          {
            modelId: 'custom-model',
            usage: expect.objectContaining({
              inputTokens: 10,
              outputTokens: 2,
              totalTokens: 12,
            }),
          },
          {
            modelId: 'custom-model',
            usage: expect.objectContaining({
              inputTokens: 20,
              outputTokens: 3,
              totalTokens: 23,
            }),
          },
        ],
      },
    })
    expect(finish).not.toHaveProperty('messageMetadata.contextUsage')
    expect(getStatus).toHaveBeenCalledTimes(2)
    expect(observe).toHaveBeenCalledTimes(1)
    expect(observe).toHaveBeenCalledWith({
      threadId: 'thread-1',
      resourceId: 'resource-1',
      force: true,
      requestContext: expect.any(RequestContext),
    })
  })

  it('persists a normalized preview from the first user message', async () => {
    installMastra()
    const initial = makeThread()
    const updateThread = vi.fn(async input => ({
      ...initial,
      ...input,
      metadata: { ...initial.metadata, ...input.metadata },
    }))
    const memory = {
      getThreadById: async () => initial,
      updateThread,
    } as unknown as ConversationMemory
    const app = createApp(memory)

    const response = await sendChat(app, [
      {
        id: 'message-user',
        role: 'user',
        parts: [{ type: 'text', text: '  hello\n   world  ' }],
      },
    ])

    expect(response.status).toBe(200)
    expect(updateThread).toHaveBeenCalledWith({
      id: 'thread-1',
      metadata: {
        titleSource: 'auto',
        runtimeConfig: RUNTIME_CONFIG,
        preserved: true,
        fallbackTitle: 'hello world',
      },
    })
  })

  it('does not replace an existing preview with a later message', async () => {
    installMastra()
    const initial = makeThread({
      metadata: {
        titleSource: 'auto',
        runtimeConfig: RUNTIME_CONFIG,
        fallbackTitle: 'First preview',
      },
    })
    const updateThread = vi.fn()
    const memory = {
      getThreadById: async () => initial,
      updateThread,
    } as unknown as ConversationMemory
    const app = createApp(memory)

    const response = await sendChat(app, [
      {
        id: 'message-user',
        role: 'user',
        parts: [{ type: 'text', text: 'Later message' }],
      },
    ])

    expect(response.status).toBe(200)
    expect(updateThread).not.toHaveBeenCalled()
  })

  it('does not write a preview for a manually titled thread', async () => {
    installMastra()
    const initial = makeThread({
      title: 'Manual title',
      metadata: {
        titleSource: 'manual',
        titlePinned: true,
        runtimeConfig: RUNTIME_CONFIG,
      },
    })
    const updateThread = vi.fn()
    const memory = {
      getThreadById: async () => initial,
      updateThread,
    } as unknown as ConversationMemory
    const app = createApp(memory)

    const response = await sendChat(app, [
      {
        id: 'message-user',
        role: 'user',
        parts: [{ type: 'text', text: 'Another question' }],
      },
    ])

    expect(response.status).toBe(200)
    expect(updateThread).not.toHaveBeenCalled()
  })

  it.each([
    ['blank text', [{ type: 'text', text: '   ' }]],
    ['non-text parts', [{ type: 'file', url: 'https://example.com/a.pdf' }]],
  ])('does not write a preview for %s', async (_name, parts) => {
    installMastra()
    const initial = makeThread()
    const updateThread = vi.fn()
    const memory = {
      getThreadById: async () => initial,
      updateThread,
    } as unknown as ConversationMemory
    const app = createApp(memory)

    const response = await sendChat(app, [
      { id: 'message-user', role: 'user', parts },
    ])

    expect(response.status).toBe(200)
    expect(updateThread).not.toHaveBeenCalled()
  })
})
