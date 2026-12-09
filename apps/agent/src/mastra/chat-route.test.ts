import { Hono } from 'hono'
import { uiMessageChunkSchema } from 'ai'
import { describe, expect, it } from 'vitest'

import { createChatRoute } from './chat-route'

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
    const mastra = {
      getAgentById: () => ({
        stream: async () => ({ fullStream }),
      }),
      getEditor: () => undefined,
      getLogger: () => undefined,
    }
    const route = createChatRoute()
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')

    const app = new Hono<{ Variables: { mastra: typeof mastra } }>()
    app.use('*', async (context, next) => {
      context.set('mastra', mastra)
      await next()
    })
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
  })
})
