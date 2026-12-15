import type { UIMessage } from 'ai'
import { describe, expect, it, vi } from 'vitest'

import {
  compactContext,
  createConversation,
  deleteConversation,
  forkConversation,
  getConversation,
  getConversationMessages,
  getWelcomeSuggestions,
  listConversations,
  renameConversation,
  updateConversationModelConfig,
} from './api'

const RESOURCE_ID = 'resource/a'
const THREAD_ID = 'thread/a'
const ENCODED_RESOURCE_ID = 'resource%2Fa'
const ENCODED_THREAD_ID = 'thread%2Fa'

const conversation = {
  id: THREAD_ID,
  resourceId: RESOURCE_ID,
  title: '新会话',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fetchReturning(response: Response) {
  return vi.fn<typeof fetch>().mockResolvedValue(response)
}

function requestBody(fetchImpl: ReturnType<typeof fetchReturning>): unknown {
  return JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))
}

describe('conversation API client', () => {
  it('creates a conversation with an initial model config', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ conversation }, 201))
    const modelConfig = { modelEntryId: 'model-b', contextUsageLimit: null }
    await createConversation(RESOURCE_ID, modelConfig, fetchImpl)
    expect(requestBody(fetchImpl)).toEqual({ resourceId: RESOURCE_ID, modelConfig })
  })

  it('updates a conversation model config', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ conversation }))
    await updateConversationModelConfig(RESOURCE_ID, THREAD_ID, {
      modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000,
    }, fetchImpl)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`http://localhost:4111/conversations/${ENCODED_THREAD_ID}/model-config?resourceId=${ENCODED_RESOURCE_ID}`)
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
    expect(requestBody(fetchImpl)).toEqual({
      resourceId: RESOURCE_ID,
      modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000,
    })
  })

  it('lists conversations for one resource', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ conversations: [conversation] }),
    )

    await expect(listConversations(RESOURCE_ID, fetchImpl)).resolves.toEqual([
      conversation,
    ])
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `http://localhost:4111/conversations?resourceId=${ENCODED_RESOURCE_ID}`,
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('GET')
  })

  it('forks an assistant message into a new conversation', async () => {
    const response = {
      conversation: { ...conversation, id: 'thread-b' },
      messages: [{ id: 'message-b', role: 'user', parts: [] }],
    }
    const fetchImpl = fetchReturning(jsonResponse(response))

    await expect(
      forkConversation(RESOURCE_ID, THREAD_ID, 'message-a', fetchImpl),
    ).resolves.toEqual(response)

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/conversations/thread%2Fa/forks?resourceId=resource%2Fa',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(requestBody(fetchImpl)).toEqual({
      resourceId: RESOURCE_ID,
      messageId: 'message-a',
    })
  })

  it('creates a conversation without sending messages', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ conversation }, 201))

    await expect(createConversation(RESOURCE_ID, undefined, fetchImpl)).resolves.toEqual(
      conversation,
    )
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/conversations',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(requestBody(fetchImpl)).toEqual({ resourceId: RESOURCE_ID })
  })

  it('requests dynamic welcome suggestions for a draft', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ suggestions: ['Plan my day', 'Review my goals'] }),
    )

    await expect(
      getWelcomeSuggestions(RESOURCE_ID, { fetchImpl }),
    ).resolves.toEqual(['Plan my day', 'Review my goals'])
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/suggestions/welcome',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(requestBody(fetchImpl)).toEqual({ resourceId: RESOURCE_ID })
  })

  it('includes an existing thread and forwards the abort signal', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ suggestions: [] }))
    const controller = new AbortController()

    await getWelcomeSuggestions(RESOURCE_ID, {
      threadId: THREAD_ID,
      signal: controller.signal,
      fetchImpl,
    })

    expect(requestBody(fetchImpl)).toEqual({
      resourceId: RESOURCE_ID,
      threadId: THREAD_ID,
    })
    expect(fetchImpl.mock.calls[0]?.[1]?.signal).toBe(controller.signal)
  })

  it('surfaces welcome suggestion request failures', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ error: 'Suggestions unavailable' }, 500),
    )

    await expect(
      getWelcomeSuggestions(RESOURCE_ID, { fetchImpl }),
    ).rejects.toMatchObject({
      name: 'ConversationApiError',
      status: 500,
    })
  })

  it('gets one conversation', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ conversation }))

    await expect(
      getConversation(RESOURCE_ID, THREAD_ID, fetchImpl),
    ).resolves.toEqual(conversation)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `http://localhost:4111/conversations/${ENCODED_THREAD_ID}?resourceId=${ENCODED_RESOURCE_ID}`,
    )
  })

  it('loads AI SDK v7 messages without writing history', async () => {
    const messages: UIMessage[] = [
      {
        id: 'message-a',
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }],
      },
    ]
    const page = {
      messages,
      hasMore: true,
      nextCursor: '2026-01-01T00:00:00.000Z',
    }
    const fetchImpl = fetchReturning(jsonResponse(page))

    await expect(
      getConversationMessages(RESOURCE_ID, THREAD_ID, { limit: 50 }, fetchImpl),
    ).resolves.toEqual(page)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `http://localhost:4111/conversations/${ENCODED_THREAD_ID}/messages?resourceId=${ENCODED_RESOURCE_ID}&limit=50`,
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('GET')
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBeUndefined()
  })

  it('omits pagination parameters that were not requested', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ messages: [], hasMore: false, nextCursor: null }),
    )

    await getConversationMessages(RESOURCE_ID, THREAD_ID, {}, fetchImpl)

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `http://localhost:4111/conversations/${ENCODED_THREAD_ID}/messages?resourceId=${ENCODED_RESOURCE_ID}`,
    )
  })

  it('encodes the before cursor', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ messages: [], hasMore: false, nextCursor: null }),
    )

    await getConversationMessages(
      RESOURCE_ID,
      THREAD_ID,
      { limit: 50, before: '2026-01-01T00:00:00.000Z' },
      fetchImpl,
    )

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `http://localhost:4111/conversations/${ENCODED_THREAD_ID}/messages?resourceId=${ENCODED_RESOURCE_ID}&limit=50&before=2026-01-01T00%3A00%3A00.000Z`,
    )
  })

  it('renames a conversation manually', async () => {
    const renamed = { ...conversation, title: 'Manual title' }
    const fetchImpl = fetchReturning(jsonResponse({ conversation: renamed }))

    await expect(
      renameConversation(RESOURCE_ID, THREAD_ID, 'Manual title', fetchImpl),
    ).resolves.toEqual(renamed)
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PATCH')
    expect(requestBody(fetchImpl)).toEqual({
      resourceId: RESOURCE_ID,
      title: 'Manual title',
    })
  })

  it('deletes a conversation and accepts an empty 204 response', async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }))

    await expect(
      deleteConversation(RESOURCE_ID, THREAD_ID, fetchImpl),
    ).resolves.toBeUndefined()
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `http://localhost:4111/conversations/${ENCODED_THREAD_ID}?resourceId=${ENCODED_RESOURCE_ID}`,
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('DELETE')
  })

  it('surfaces the bounded server error message and status', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ error: 'Conversation not found' }, 404),
    )

    await expect(
      getConversation(RESOURCE_ID, THREAD_ID, fetchImpl),
    ).rejects.toMatchObject({
      message: 'Conversation not found',
      status: 404,
    })
  })

  it('rejects malformed successful responses', async () => {
    const fetchImpl = fetchReturning(
      new Response('<html>not JSON</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    )

    await expect(listConversations(RESOURCE_ID, fetchImpl)).rejects.toThrow(
      'Mastra returned an invalid response',
    )
  })

  it('never attaches API keys to conversation requests', async () => {
    process.env.DEEPSEEK_API_KEY = 'deepseek-secret'
    process.env.OPENAI_API_KEY = 'openai-secret'
    const fetchImpl = fetchReturning(jsonResponse({ conversations: [] }))

    await listConversations(RESOURCE_ID, fetchImpl)

    const init = fetchImpl.mock.calls[0]?.[1]
    expect(JSON.stringify(init?.headers)).not.toContain('secret')
    expect(String(init?.body)).not.toContain('secret')
    delete process.env.DEEPSEEK_API_KEY
    delete process.env.OPENAI_API_KEY
  })
})

describe('context usage API client', () => {
  const usage = {
    enabled: true,
    messageTokens: 3420,
    messageThreshold: 6000,
    observationTokens: 0,
    observationThreshold: 40000,
    isCompacting: false,
    canCompact: true,
    lastObservedAt: null,
    generationCount: 0,
  }

  it('requests a compaction for a thread', async () => {
    const result = {
      usage: {
        ...usage,
        messageTokens: 800,
        lastObservedAt: '2026-12-10T10:00:00.000Z',
      },
      observed: true,
      reflected: false,
    }
    const fetchImpl = fetchReturning(jsonResponse(result))

    await expect(
      compactContext(RESOURCE_ID, THREAD_ID, fetchImpl),
    ).resolves.toEqual(result)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/context/compact',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(requestBody(fetchImpl)).toEqual({
      resourceId: RESOURCE_ID,
      threadId: THREAD_ID,
    })
  })
})
