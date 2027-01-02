import { testScope } from '@/test/scope'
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
  threadId: string,
  fetchImpl: typeof fetch,
  beforeSend?: () => Promise<string>,
  onUserMessage?: (threadId: string, message: UIMessage) => void,
) {
  const transport = createChatTransport({
    scope: testScope,
    threadId,
    fetchImpl,
    beforeSend,
    onUserMessage,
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
    const onUserMessage = vi.fn()

    await send('new', fetchImpl, beforeSend, onUserMessage)

    expect(beforeSend).toHaveBeenCalledTimes(1)
    expect(onUserMessage).toHaveBeenCalledWith(
      'thread-created',
      expect.objectContaining({
        ...messages[1],
        metadata: { createdAt: expect.any(String) },
      }),
    )
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(
      JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)).memory,
    ).toEqual({
      thread: 'thread-created',
    })
  })

  it('creates the draft thread only for the first send', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const beforeSend = vi.fn(async () => 'thread-created')
    const transport = createChatTransport({
      scope: testScope,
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

    await send('thread-a', fetchImpl)

    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe(location.origin + '/chat/personalAssistant')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({
      messages: [
        expect.objectContaining({
          ...messages[1],
          metadata: { createdAt: expect.any(String) },
        }),
      ],
      memory: { thread: 'thread-a' },
    })
  })

  it('includes the edit target only for an edited send', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const onEditStart = vi.fn()
    const transport = createChatTransport({
      scope: testScope,
      threadId: 'thread-a',
      fetchImpl,
      getReplaceFromMessageId: () => 'old-message',
      onEditStart,
    })

    await transport.sendMessages({
      chatId: 'thread-a',
      messages,
      messageId: undefined,
      trigger: 'submit-message',
      abortSignal: new AbortController().signal,
    })

    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      messages: [expect.objectContaining({ id: 'new-message' })],
      memory: { thread: 'thread-a' },
      replaceFromMessageId: 'old-message',
    })
    expect(onEditStart).toHaveBeenCalledTimes(1)
  })

  it('consumes the edit target before a failed beforeSend can leave it stale', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const getReplaceFromMessageId = vi.fn(() => 'old-message')
    const transport = createChatTransport({
      scope: testScope,
      threadId: 'thread-a',
      fetchImpl,
      beforeSend: async () => {
        throw new Error('thread creation failed')
      },
      getReplaceFromMessageId,
    })

    await expect(
      transport.sendMessages({
        chatId: 'thread-a',
        messages,
        messageId: undefined,
        trigger: 'submit-message',
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toThrow('thread creation failed')

    expect(getReplaceFromMessageId).toHaveBeenCalledTimes(1)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('passes the current thread and newest user message to the preview callback', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const onUserMessage = vi.fn()

    await send('thread-a', fetchImpl, undefined, onUserMessage)

    expect(onUserMessage).toHaveBeenCalledWith(
      'thread-a',
      expect.objectContaining({
        ...messages[1],
        metadata: { createdAt: expect.any(String) },
      }),
    )
  })

  it('sends creation time with the newest user message and preserves metadata', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const newestMessage: UIMessage = {
      id: 'new-message',
      role: 'user',
      parts: [{ type: 'text', text: 'Newest message' }],
      metadata: { custom: { preserved: true } },
    }
    const onUserMessage = vi.fn()
    const transport = createChatTransport({
      scope: testScope,
      threadId: 'thread-a',
      fetchImpl,
      onUserMessage,
    })

    await transport.sendMessages({
      chatId: 'thread-a',
      messages: [messages[0]!, newestMessage],
      messageId: undefined,
      trigger: 'submit-message',
      abortSignal: new AbortController().signal,
    })

    const sentMessage = onUserMessage.mock.calls[0]?.[1] as UIMessage
    const metadata = sentMessage.metadata as Record<string, unknown>
    expect(metadata).toMatchObject({
      createdAt: expect.any(String),
      custom: { preserved: true },
    })
    expect(Number.isNaN(Date.parse(String(metadata.createdAt)))).toBe(false)
    expect(newestMessage.metadata).toEqual({ custom: { preserved: true } })
    expect(
      JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)).messages[0]
        .metadata,
    ).toEqual(metadata)
  })

  it('keeps an existing creation time when a user message is sent again', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const newestMessage: UIMessage = {
      id: 'new-message',
      role: 'user',
      parts: [{ type: 'text', text: 'Newest message' }],
      metadata: { createdAt: '2026-01-01T00:00:00.000Z' },
    }
    const onUserMessage = vi.fn()
    const transport = createChatTransport({
      scope: testScope,
      threadId: 'thread-a',
      fetchImpl,
      onUserMessage,
    })

    await transport.sendMessages({
      chatId: 'thread-a',
      messages: [newestMessage],
      messageId: undefined,
      trigger: 'submit-message',
      abortSignal: new AbortController().signal,
    })

    expect(onUserMessage.mock.calls[0]?.[1]).toMatchObject({
      metadata: { createdAt: '2026-01-01T00:00:00.000Z' },
    })
  })

  it('uses the memory IDs of the currently selected conversation', async () => {
    const firstFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())
    const secondFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())

    await send('thread-a', firstFetch)
    await send('thread-b', secondFetch)

    expect(
      JSON.parse(String(firstFetch.mock.calls[0]?.[1]?.body)).memory,
    ).toEqual({
      thread: 'thread-a',
    })
    expect(
      JSON.parse(String(secondFetch.mock.calls[0]?.[1]?.body)).memory,
    ).toEqual({
      thread: 'thread-b',
    })
  })

  it('never sends server API keys to the browser request', async () => {
    process.env.DEEPSEEK_API_KEY = 'deepseek-secret'
    process.env.OPENAI_API_KEY = 'openai-secret'
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(emptyStreamResponse())

    await send('thread-a', fetchImpl)

    const init = fetchImpl.mock.calls[0]?.[1]
    const request = JSON.stringify({ headers: init?.headers, body: init?.body })
    expect(request).not.toContain('deepseek-secret')
    expect(request).not.toContain('openai-secret')
  })
})

it('只在用户指定的重试中禁用搜索，保留问题 ID 并解析受限响应', async () => {
  const issue = {
    code: 'public_quota_exhausted',
    service: 'search',
    scope: 'user',
    error: '限额',
  }
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(emptyStreamResponse())
    .mockResolvedValueOnce(Response.json(issue, { status: 429 }))
  const transport = createChatTransport({
    scope: { ...testScope, kind: 'anonymous' },
    threadId: 't',
    fetchImpl,
    takeDisableSearch: vi.fn().mockReturnValueOnce(true),
  })
  const sendAgain = () =>
    transport.sendMessages({
      chatId: 't',
      messages,
      messageId: undefined,
      trigger: 'submit-message',
      abortSignal: undefined,
    })
  await sendAgain()
  expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toMatchObject({
    disableSearch: true,
    regenerate: true,
    messages: [{ id: 'new-message' }],
  })
  await expect(sendAgain()).rejects.toMatchObject({ issue })
  expect(
    JSON.parse(String(fetchImpl.mock.calls[1]![1]?.body)),
  ).not.toHaveProperty('disableSearch')
})
it('binds response id at fetch time even for a 200 stream', async () => {
  const id = '2c37c25c-4909-4f76-b19b-410e1f814ddb'
  const keep = vi.fn(),
    beginAttempt = vi.fn(() => keep)
  const response = emptyStreamResponse()
  response.headers.set('X-Request-Id', id)
  const transport = createChatTransport({
    scope: testScope,
    threadId: 't',
    beginAttempt,
    fetchImpl: async () => response,
  })
  await transport.sendMessages({
    chatId: 't',
    messages,
    messageId: undefined,
    trigger: 'submit-message',
    abortSignal: new AbortController().signal,
  })
  expect(beginAttempt).toHaveBeenCalledOnce()
  expect(keep.mock.calls[0]?.[0]).toBe(id)
})

it('成员请求失败时解析响应并保留状态码，避免把 JSON 显示成消息', async () => {
  const transport = createChatTransport({
    scope: { ...testScope, kind: 'member' },
    threadId: 't',
    fetchImpl: async () =>
      Response.json(
        { error: 'internal_error', detail: 'private' },
        { status: 503 },
      ),
  })
  await expect(
    transport.sendMessages({
      chatId: 't',
      messages,
      messageId: undefined,
      trigger: 'submit-message',
      abortSignal: undefined,
    }),
  ).rejects.toMatchObject({
    status: 503,
    message: expect.not.stringMatching(/private|internal_error|[{}]/),
  })
})

it('聊天网络中断时不把底层异常详情交给消息区', async () => {
  const transport = createChatTransport({
    scope: testScope,
    threadId: 't',
    fetchImpl: async () => {
      throw new TypeError('fetch failed: private')
    },
  })
  await expect(
    transport.sendMessages({
      chatId: 't',
      messages,
      messageId: undefined,
      trigger: 'submit-message',
      abortSignal: undefined,
    }),
  ).rejects.toMatchObject({ message: expect.not.stringContaining('private') })
})
