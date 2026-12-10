import type { UIMessage } from 'ai'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createChatTransport } from './chat-transport'

const messages: UIMessage[] = [
  {
    id: 'old-message',
    role: 'user',
    parts: [{ type: 'text', text: 'Older message' }],
  },
  {
    id: 'new-message',
    role: 'user',
    parts: [{ type: 'text', text: 'Newest message' }],
  },
]

function emptyStreamResponse(): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
}

async function send(
  resourceId: string,
  threadId: string,
  fetchImpl: typeof fetch,
  beforeSend?: () => Promise<string>,
) {
  const transport = createChatTransport({
    resourceId,
    threadId,
    fetchImpl,
    beforeSend,
  })
  await transport.sendMessages({
    chatId: threadId,
    messages,
    messageId: undefined,
    trigger: 'submit-message',
    abortSignal: new AbortController().signal,
  })
}

afterEach(() => {
  delete process.env.DEEPSEEK_API_KEY
  delete process.env.OPENAI_API_KEY
})

describe('chat transport', () => {
  it('creates the thread before sending and uses the created memory id', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const beforeSend = vi.fn(async () => 'thread-created')

    await send('resource-a', 'new', fetchImpl, beforeSend)

    expect(beforeSend).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(
      JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)).memory,
    ).toEqual({
      resource: 'resource-a',
      thread: 'thread-created',
    })
  })

  it('creates the draft thread only for the first send', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const beforeSend = vi.fn(async () => 'thread-created')
    const transport = createChatTransport({
      resourceId: 'resource-a',
      threadId: 'new',
      fetchImpl,
      beforeSend,
    })
    const request = {
      chatId: 'new',
      messages,
      messageId: undefined,
      trigger: 'submit-message' as const,
      abortSignal: new AbortController().signal,
    }

    await transport.sendMessages(request)
    await transport.sendMessages(request)

    expect(beforeSend).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    for (const [, init] of fetchImpl.mock.calls) {
      expect(JSON.parse(String(init?.body)).memory.thread).toBe(
        'thread-created',
      )
    }
  })

  it('posts only the newest message and current memory IDs to Mastra', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())

    await send('resource-a', 'thread-a', fetchImpl)

    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe('http://localhost:4111/chat/personalAssistant')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({
      messages: [messages[1]],
      memory: { resource: 'resource-a', thread: 'thread-a' },
    })
  })

  it('uses the memory IDs of the currently selected conversation', async () => {
    const firstFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const secondFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())

    await send('resource-a', 'thread-a', firstFetch)
    await send('resource-a', 'thread-b', secondFetch)

    expect(
      JSON.parse(String(firstFetch.mock.calls[0]?.[1]?.body)).memory,
    ).toEqual({
      resource: 'resource-a',
      thread: 'thread-a',
    })
    expect(
      JSON.parse(String(secondFetch.mock.calls[0]?.[1]?.body)).memory,
    ).toEqual({
      resource: 'resource-a',
      thread: 'thread-b',
    })
  })

  it('never sends server API keys to the browser request', async () => {
    process.env.DEEPSEEK_API_KEY = 'deepseek-secret'
    process.env.OPENAI_API_KEY = 'openai-secret'
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())

    await send('resource-a', 'thread-a', fetchImpl)

    const init = fetchImpl.mock.calls[0]?.[1]
    const request = JSON.stringify({ headers: init?.headers, body: init?.body })
    expect(request).not.toContain('deepseek-secret')
    expect(request).not.toContain('openai-secret')
  })
})
