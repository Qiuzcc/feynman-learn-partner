import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'

import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'

import type { ConversationMemory } from './conversation-service'
import { createConversationRoutes } from './conversation-routes'

const RESOURCE_ID = 'resource-a'
const OTHER_RESOURCE_ID = 'resource-b'

function makeThread(overrides: Partial<StorageThreadType> = {}): StorageThreadType {
  return {
    id: 'thread-a',
    resourceId: RESOURCE_ID,
    title: '新会话',
    metadata: { titleSource: 'auto' },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
}

class FakeConversationMemory implements ConversationMemory {
  readonly threads = new Map<string, StorageThreadType>()
  readonly messages = new Map<string, MastraDBMessage[]>()
  recallCalls = 0
  listError?: Error

  constructor(initialThreads: StorageThreadType[] = []) {
    for (const item of initialThreads) this.threads.set(item.id, item)
  }

  async listThreads() {
    if (this.listError) throw this.listError
    return {
      threads: [...this.threads.values()],
      total: this.threads.size,
      page: 0,
      perPage: false as const,
      hasMore: false,
    }
  }

  async createThread(input: {
    resourceId: string
    threadId?: string
    title?: string
    metadata?: Record<string, unknown>
  }) {
    const created = makeThread({
      id: input.threadId ?? crypto.randomUUID(),
      resourceId: input.resourceId,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    })
    this.threads.set(created.id, created)
    return created
  }

  async getThreadById({ threadId }: { threadId: string }) {
    return this.threads.get(threadId) ?? null
  }

  async updateThread(input: {
    id: string
    title?: string
    metadata?: Record<string, unknown>
  }) {
    const current = this.threads.get(input.id)
    if (!current) throw new Error('missing thread')
    const updated = {
      ...current,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
      updatedAt: new Date('2026-01-03T00:00:00.000Z'),
    }
    this.threads.set(updated.id, updated)
    return updated
  }

  async deleteThread(threadId: string) {
    this.threads.delete(threadId)
    this.messages.delete(threadId)
  }

  async recall({ threadId }: { threadId: string }) {
    this.recallCalls += 1
    const messages = this.messages.get(threadId) ?? []
    return {
      messages,
      total: messages.length,
      page: 0,
      perPage: false as const,
      hasMore: false,
    }
  }
}

function createApp(memory: FakeConversationMemory) {
  const app = new Hono()
  for (const route of createConversationRoutes(async () => memory)) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
  return app
}

async function json(response: Response): Promise<unknown> {
  return response.json()
}

describe('conversation routes', () => {
  it('lists conversations for a resource', async () => {
    const app = createApp(
      new FakeConversationMemory([
        makeThread({ id: 'older', updatedAt: new Date('2026-01-01T00:00:00.000Z') }),
        makeThread({ id: 'newer', updatedAt: new Date('2026-01-05T00:00:00.000Z') }),
        makeThread({ id: 'other', resourceId: OTHER_RESOURCE_ID }),
      ]),
    )

    const response = await app.request(`/conversations?resourceId=${RESOURCE_ID}`)

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      conversations: [
        expect.objectContaining({ id: 'newer' }),
        expect.objectContaining({ id: 'older' }),
      ],
    })
  })

  it('creates a conversation', async () => {
    const app = createApp(new FakeConversationMemory())

    const response = await app.request('/conversations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID }),
    })

    expect(response.status).toBe(201)
    expect(await json(response)).toEqual({
      conversation: expect.objectContaining({
        resourceId: RESOURCE_ID,
        title: '新会话',
      }),
    })
  })

  it('gets one owned conversation', async () => {
    const app = createApp(new FakeConversationMemory([makeThread()]))

    const response = await app.request(
      `/conversations/thread-a?resourceId=${RESOURCE_ID}`,
    )

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      conversation: expect.objectContaining({ id: 'thread-a' }),
    })
  })

  it('gets AI SDK v7 messages for an owned conversation', async () => {
    const memory = new FakeConversationMemory([makeThread()])
    memory.messages.set('thread-a', [
      {
        id: 'message-user',
        role: 'user',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        threadId: 'thread-a',
        resourceId: RESOURCE_ID,
        content: {
          format: 2,
          parts: [{ type: 'text', text: 'Hello' }],
        },
      },
    ])
    const app = createApp(memory)

    const response = await app.request(
      `/conversations/thread-a/messages?resourceId=${RESOURCE_ID}`,
    )

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      messages: [
        expect.objectContaining({
          id: 'message-user',
          role: 'user',
          parts: [{ type: 'text', text: 'Hello' }],
        }),
      ],
    })
  })

  it('renames a conversation manually', async () => {
    const memory = new FakeConversationMemory([makeThread()])
    const app = createApp(memory)

    const response = await app.request('/conversations/thread-a', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID, title: '  Manual title  ' }),
    })

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      conversation: expect.objectContaining({ title: 'Manual title' }),
    })
    expect(memory.threads.get('thread-a')?.metadata).toEqual({
      titleSource: 'manual',
    })
  })

  it('generates an automatic title without replacing a manual title', async () => {
    const memory = new FakeConversationMemory([
      makeThread({ title: 'Manual title', metadata: { titleSource: 'manual' } }),
    ])
    const app = createApp(memory)

    const response = await app.request('/conversations/thread-a/title', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: RESOURCE_ID,
        firstUserText: 'A new automatic title',
      }),
    })

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      conversation: expect.objectContaining({ title: 'Manual title' }),
    })
  })

  it('deletes an owned conversation with an empty 204 response', async () => {
    const memory = new FakeConversationMemory([makeThread()])
    const app = createApp(memory)

    const response = await app.request(
      `/conversations/thread-a?resourceId=${RESOURCE_ID}`,
      { method: 'DELETE' },
    )

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    expect(memory.threads.has('thread-a')).toBe(false)
  })

  it.each([
    [
      'missing list resource',
      new Request('http://localhost/conversations'),
    ],
    [
      'blank list resource',
      new Request('http://localhost/conversations?resourceId=%20'),
    ],
    [
      'missing get resource',
      new Request('http://localhost/conversations/thread-a'),
    ],
    [
      'invalid create JSON',
      new Request('http://localhost/conversations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      }),
    ],
    [
      'missing create resource',
      new Request('http://localhost/conversations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
    ],
    [
      'invalid rename body',
      new Request('http://localhost/conversations/thread-a', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId: RESOURCE_ID, title: 42 }),
      }),
    ],
    [
      'invalid title body',
      new Request('http://localhost/conversations/thread-a/title', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId: RESOURCE_ID, firstUserText: 42 }),
      }),
    ],
  ])('returns 400 for %s', async (_name, request) => {
    const response = await createApp(new FakeConversationMemory([makeThread()])).request(
      request,
    )

    expect(response.status).toBe(400)
    expect(await json(response)).toEqual({ error: expect.any(String) })
  })

  it.each([
    ['get', new Request(`http://localhost/conversations/thread-a?resourceId=${OTHER_RESOURCE_ID}`)],
    [
      'messages',
      new Request(`http://localhost/conversations/thread-a/messages?resourceId=${OTHER_RESOURCE_ID}`),
    ],
    [
      'rename',
      new Request('http://localhost/conversations/thread-a', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId: OTHER_RESOURCE_ID, title: 'Renamed' }),
      }),
    ],
    [
      'title',
      new Request('http://localhost/conversations/thread-a/title', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          resourceId: OTHER_RESOURCE_ID,
          firstUserText: 'Question',
        }),
      }),
    ],
    [
      'delete',
      new Request(`http://localhost/conversations/thread-a?resourceId=${OTHER_RESOURCE_ID}`, {
        method: 'DELETE',
      }),
    ],
  ])('returns 404 without leaking another resource thread from %s', async (_name, request) => {
    const memory = new FakeConversationMemory([makeThread()])
    const response = await createApp(memory).request(request)

    expect(response.status).toBe(404)
    expect(await json(response)).toEqual({ error: 'Conversation not found' })
    expect(memory.threads.get('thread-a')?.title).toBe('新会话')
    expect(memory.recallCalls).toBe(0)
  })

  it('hides unexpected server errors and stack traces', async () => {
    const memory = new FakeConversationMemory()
    memory.listError = new Error('database password leaked')
    const response = await createApp(memory).request(
      `/conversations?resourceId=${RESOURCE_ID}`,
    )

    expect(response.status).toBe(500)
    expect(await json(response)).toEqual({ error: 'Internal server error' })
  })
})
