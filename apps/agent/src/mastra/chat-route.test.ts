import type { StorageThreadType } from '@mastra/core/memory'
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
        type: 'finish',
        runId: 'run-1',
        payload: {
          stepResult: { reason: 'tool-calls' },
          output: {
            usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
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
  it('streams AI SDK v7 UI message chunks', async () => {
    installMastra()
    const initial = makeThread()
    const memory = {
      getThreadById: async () => initial,
      updateThread: vi.fn(async input => ({
        ...initial,
        ...input,
        metadata: { ...initial.metadata, ...input.metadata },
      })),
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
