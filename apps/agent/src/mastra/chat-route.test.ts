import { Hono } from 'hono'
import { RequestContext } from '@mastra/core/request-context'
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

function sseFrames(body: string): unknown[] {
  return body
    .split('\n')
    .filter(line => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map(line => JSON.parse(line.slice('data: '.length)) as unknown)
}

describe('chat route', () => {
  it('streams AI SDK v7 UI message chunks from Mastra tool chunks', async () => {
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
    const mastra = {
      getAgentById: () => ({
        stream: async () => ({ fullStream }),
      }),
      getEditor: () => undefined,
      getLogger: () => undefined,
    }
    singleton.mastra = mastra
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
      getThreadById: async () => ({
        id: 'thread-1',
        resourceId: 'resource-1',
        metadata: {
          runtimeConfig: {
            connectionId: 'connection-1',
            providerId: 'custom',
            providerName: 'Custom',
            baseUrl: 'https://api.example.com/v1',
            modelId: 'custom-model',
            contextUsageLimit: 20,
          },
        },
      }),
      omEngine: Promise.resolve({
        getStatus,
        observe,
      }),
    } as unknown as ConversationMemory
    const settings = {
      getConnectionApiKey: async () => 'current-secret-key',
    } as unknown as SettingsService
    const route = createChatRoute(async () => memory, settings)
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')

    const app = new Hono()
    app.on(['POST'], route.path, route.handler as never)

    const response = await app.request('/chat/personalAssistant', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'message-user',
            role: 'user',
            parts: [{ type: 'text', text: 'Search DeepSeek' }],
          },
        ],
        memory: { resource: 'resource-1', thread: 'thread-1' },
      }),
    })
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
})
