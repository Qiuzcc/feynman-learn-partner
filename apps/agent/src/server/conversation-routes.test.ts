import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'

import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'

import {
  ConversationConfigurationError,
  type ConversationMemory,
  type ConversationSettingsProvider,
} from './conversation-service'
import { createConversationRoutes } from './conversation-routes'

const RESOURCE_ID = 'resource-a'
const OTHER_RESOURCE_ID = 'resource-b'
const SETTINGS: ConversationSettingsProvider = {
  buildRuntimeConfig: async input => ({
    modelEntryId: input.modelEntryId,
    connectionId: 'connection-a',
    providerId: 'openai',
    providerName: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-4o-mini',
    ...(input.reasoningLevel ? { reasoningLevel: input.reasoningLevel } : {}),
    contextUsageLimit: input.contextUsageLimit,
  }),
  getConversationRuntimeConfig: async () => ({
    modelEntryId: 'model-a',
    connectionId: 'connection-a',
    providerId: 'openai',
    providerName: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    modelId: 'gpt-4o-mini',
    reasoningLevel: 'standard',
    contextUsageLimit: 200_000,
  }),
}

function makeThread(
  overrides: Partial<StorageThreadType> = {},
): StorageThreadType {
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
  lastRecallArgs: Parameters<ConversationMemory['recall']>[0] | undefined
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

  async cloneThread(input: Parameters<ConversationMemory['cloneThread']>[0]) {
    const sourceMessages = this.messages.get(input.sourceThreadId) ?? []
    const selectedIds = input.options?.messageFilter?.messageIds
    const selected = selectedIds
      ? sourceMessages.filter(message => selectedIds.includes(message.id))
      : sourceMessages
    const clonedMessages = selected.map(message => ({
      ...message,
      id: `fork-${message.role}`,
      threadId: 'thread-fork',
    }))
    const thread = makeThread({
      id: 'thread-fork',
      title: input.title ?? '',
      metadata: input.metadata ?? {},
      createdAt: new Date('2026-01-04T00:00:00.000Z'),
      updatedAt: new Date('2026-01-04T00:00:00.000Z'),
    })
    this.threads.set(thread.id, thread)
    this.messages.set(thread.id, clonedMessages)
    return { thread, clonedMessages }
  }

  async saveMessages({ messages }: { messages: MastraDBMessage[] }) {
    const current = this.messages.get(messages[0]?.threadId ?? '') ?? []
    this.messages.set(messages[0]?.threadId ?? '', [...current, ...messages])
  }

  async deleteMessages(messageIds: string[]) {
    const ids = new Set(messageIds)
    for (const [threadId, messages] of this.messages) {
      this.messages.set(
        threadId,
        messages.filter(message => !ids.has(message.id)),
      )
    }
  }

  async recall(args: Parameters<ConversationMemory['recall']>[0]) {
    this.recallCalls += 1
    this.lastRecallArgs = args
    const all = [...(this.messages.get(args.threadId) ?? [])]
    const sorted =
      args.orderBy?.direction === 'DESC'
        ? all.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        : all
    const end = args.filter?.dateRange?.end
    const filtered = end
      ? sorted.filter(item =>
          args.filter?.dateRange?.endExclusive
            ? item.createdAt.getTime() < end.getTime()
            : item.createdAt.getTime() <= end.getTime(),
        )
      : sorted
    const perPage =
      typeof args.perPage === 'number' ? args.perPage : filtered.length
    const start = (args.page ?? 0) * perPage
    const window = filtered
      .slice(start, start + perPage)
      .sort(
        (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
      )
    return {
      messages: window,
      hasMore: start + window.length < filtered.length,
    }
  }
}

function createApp(
  memory: FakeConversationMemory,
  settings: ConversationSettingsProvider = SETTINGS,
) {
  const app = new Hono()
  for (const route of createConversationRoutes(
    async () => memory,
    () => settings,
  )) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
  return app
}

async function json(response: Response): Promise<unknown> {
  return response.json()
}

describe('conversation routes', () => {
  it('updates the model config of an owned conversation', async () => {
    const app = createApp(new FakeConversationMemory([makeThread()]))
    const response = await app.request('/conversations/thread-a/model-config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: RESOURCE_ID,
        modelEntryId: 'model-b',
        reasoningLevel: 'deep',
        contextUsageLimit: 400_000,
      }),
    })
    expect(response.status).toBe(200)
    expect(await json(response)).toMatchObject({
      conversation: {
        modelConfig: {
          modelEntryId: 'model-b',
          reasoningLevel: 'deep',
          contextUsageLimit: 400_000,
        },
      },
    })
  })

  it.each([
    { resourceId: RESOURCE_ID, modelEntryId: '', contextUsageLimit: null },
    { resourceId: RESOURCE_ID, modelEntryId: 'model-b' },
    {
      resourceId: RESOURCE_ID,
      modelEntryId: 'model-b',
      reasoningLevel: 'invalid',
      contextUsageLimit: null,
    },
  ])('rejects an invalid model config body', async body => {
    const app = createApp(new FakeConversationMemory([makeThread()]))
    const response = await app.request('/conversations/thread-a/model-config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    expect(response.status).toBe(400)
  })

  it('returns 404 when updating a thread owned by another resource', async () => {
    const app = createApp(new FakeConversationMemory([makeThread()]))
    const response = await app.request('/conversations/thread-a/model-config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: OTHER_RESOURCE_ID,
        modelEntryId: 'model-b',
        contextUsageLimit: null,
      }),
    })
    expect(response.status).toBe(404)
  })

  it('creates a conversation with an initial model config', async () => {
    const memory = new FakeConversationMemory()
    const app = createApp(memory)
    const response = await app.request('/conversations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: RESOURCE_ID,
        modelConfig: { modelEntryId: 'model-b', contextUsageLimit: null },
      }),
    })
    expect(response.status).toBe(201)
    expect([...memory.threads.values()][0]?.metadata).toMatchObject({
      runtimeConfig: { modelEntryId: 'model-b', contextUsageLimit: null },
    })
  })

  it('lists conversations for a resource', async () => {
    const app = createApp(
      new FakeConversationMemory([
        makeThread({
          id: 'older',
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        }),
        makeThread({
          id: 'newer',
          updatedAt: new Date('2026-01-05T00:00:00.000Z'),
        }),
        makeThread({ id: 'other', resourceId: OTHER_RESOURCE_ID }),
      ]),
    )

    const response = await app.request(
      `/conversations?resourceId=${RESOURCE_ID}`,
    )

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      conversations: [
        expect.objectContaining({ id: 'newer' }),
        expect.objectContaining({ id: 'older' }),
      ],
    })
  })

  it('creates a conversation with its runtime snapshot', async () => {
    const memory = new FakeConversationMemory()
    const app = createApp(memory)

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
    expect([...memory.threads.values()][0]?.metadata).toEqual({
      titleSource: 'auto',
      runtimeConfig: await SETTINGS.getConversationRuntimeConfig(),
    })
  })

  it('returns 409 without creating a thread when no default model is configured', async () => {
    const memory = new FakeConversationMemory()
    const app = createApp(memory, {
      buildRuntimeConfig: SETTINGS.buildRuntimeConfig,
      getConversationRuntimeConfig: async () => {
        throw new ConversationConfigurationError()
      },
    })

    const response = await app.request('/conversations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID }),
    })

    expect(response.status).toBe(409)
    expect(await json(response)).toEqual({
      error: '请先在设置页配置默认模型',
    })
    expect(memory.threads.size).toBe(0)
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
      hasMore: false,
      nextCursor: null,
    })
  })

  it('forks an assistant message into a new conversation', async () => {
    const memory = new FakeConversationMemory([makeThread()])
    memory.messages.set('thread-a', [
      {
        id: 'message-user',
        role: 'user',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        threadId: 'thread-a',
        resourceId: RESOURCE_ID,
        content: { format: 2, parts: [{ type: 'text', text: 'Hello' }] },
      },
      {
        id: 'message-assistant',
        role: 'assistant',
        createdAt: new Date('2026-01-01T00:00:01.000Z'),
        threadId: 'thread-a',
        resourceId: RESOURCE_ID,
        content: { format: 2, parts: [{ type: 'text', text: 'Hi' }] },
      },
    ])
    const app = createApp(memory)

    const response = await app.request('/conversations/thread-a/forks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: RESOURCE_ID,
        messageId: 'message-assistant',
      }),
    })

    expect(response.status).toBe(200)
    expect(await json(response)).toMatchObject({
      conversation: { id: 'thread-fork', title: '新会话（分支）' },
      messages: [
        expect.objectContaining({ id: 'fork-user', role: 'user' }),
        expect.objectContaining({ id: 'fork-assistant', role: 'assistant' }),
      ],
    })
  })

  it('returns a typed error when forked OM rebuilding fails', async () => {
    const memory = new FakeConversationMemory([makeThread()])
    memory.messages.set('thread-a', [
      {
        id: 'message-assistant',
        role: 'assistant',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        threadId: 'thread-a',
        resourceId: RESOURCE_ID,
        content: { format: 2, parts: [{ type: 'text', text: 'Hello' }] },
      },
    ])
    Object.assign(memory, {
      omEngine: Promise.resolve({
        clear: vi.fn(async () => undefined),
        observe: vi.fn(async () => {
          throw new Error('observer failed')
        }),
      }),
    })
    const app = createApp(memory)

    const response = await app.request('/conversations/thread-a/forks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: RESOURCE_ID,
        messageId: 'message-assistant',
      }),
    })

    expect(response.status).toBe(500)
    expect(await json(response)).toEqual({
      error: '上下文记忆重建失败',
      code: 'OM_REBUILD_FAILED',
    })
    expect(memory.threads.has('thread-fork')).toBe(false)
  })

  it('returns 404 when forking a non-assistant message', async () => {
    const memory = new FakeConversationMemory([makeThread()])
    memory.messages.set('thread-a', [
      {
        id: 'message-user',
        role: 'user',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        threadId: 'thread-a',
        resourceId: RESOURCE_ID,
        content: { format: 2, parts: [{ type: 'text', text: 'Hello' }] },
      },
    ])
    const app = createApp(memory)

    const response = await app.request('/conversations/thread-a/forks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: RESOURCE_ID,
        messageId: 'message-user',
      }),
    })

    expect(response.status).toBe(404)
  })

  it('returns 404 when forking a thread owned by another resource', async () => {
    const app = createApp(new FakeConversationMemory([makeThread()]))

    const response = await app.request('/conversations/thread-a/forks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: OTHER_RESOURCE_ID,
        messageId: 'message-assistant',
      }),
    })

    expect(response.status).toBe(404)
  })

  it.each([
    [
      'limit=0',
      '/conversations/thread-a/messages?resourceId=resource-a&limit=0',
    ],
    [
      'limit=201',
      '/conversations/thread-a/messages?resourceId=resource-a&limit=201',
    ],
    [
      'limit=abc',
      '/conversations/thread-a/messages?resourceId=resource-a&limit=abc',
    ],
    [
      'before=not-a-date',
      '/conversations/thread-a/messages?resourceId=resource-a&before=not-a-date',
    ],
  ])('rejects invalid pagination (%s)', async (_name, path) => {
    const app = createApp(new FakeConversationMemory([makeThread()]))

    const response = await app.request(path)

    expect(response.status).toBe(400)
  })

  it('forwards limit and before to the service', async () => {
    const memory = new FakeConversationMemory([makeThread()])
    const app = createApp(memory)

    const response = await app.request(
      '/conversations/thread-a/messages?resourceId=resource-a&limit=2&before=2026-01-01T00%3A00%3A01.000Z',
    )

    expect(response.status).toBe(200)
    expect(await json(response)).toMatchObject({
      hasMore: false,
      nextCursor: null,
    })
    expect(memory.lastRecallArgs).toMatchObject({
      perPage: 2,
      orderBy: { field: 'createdAt', direction: 'DESC' },
      filter: {
        dateRange: {
          end: new Date('2026-01-01T00:00:01.000Z'),
          endExclusive: true,
        },
      },
    })
  })

  it('renames a conversation manually', async () => {
    const memory = new FakeConversationMemory([makeThread()])
    const app = createApp(memory)

    const response = await app.request('/conversations/thread-a', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: RESOURCE_ID,
        title: '  Manual title  ',
      }),
    })

    expect(response.status).toBe(200)
    expect(await json(response)).toEqual({
      conversation: expect.objectContaining({ title: 'Manual title' }),
    })
    expect(memory.threads.get('thread-a')?.metadata).toMatchObject({
      titleSource: 'manual',
      titlePinned: true,
    })
    expect(
      memory.threads.get('thread-a')?.metadata?.fallbackTitle,
    ).toBeUndefined()
  })

  it('does not expose the legacy automatic title endpoint', async () => {
    const app = createApp(new FakeConversationMemory([makeThread()]))

    const response = await app.request('/conversations/thread-a/title', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        resourceId: RESOURCE_ID,
        firstUserText: 'A new automatic title',
      }),
    })

    expect(response.status).toBe(404)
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
    ['missing list resource', new Request('http://localhost/conversations')],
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
  ])('returns 400 for %s', async (_name, request) => {
    const response = await createApp(
      new FakeConversationMemory([makeThread()]),
    ).request(request)

    expect(response.status).toBe(400)
    expect(await json(response)).toEqual({ error: expect.any(String) })
  })

  it.each([
    [
      'get',
      new Request(
        `http://localhost/conversations/thread-a?resourceId=${OTHER_RESOURCE_ID}`,
      ),
    ],
    [
      'messages',
      new Request(
        `http://localhost/conversations/thread-a/messages?resourceId=${OTHER_RESOURCE_ID}`,
      ),
    ],
    [
      'rename',
      new Request('http://localhost/conversations/thread-a', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          resourceId: OTHER_RESOURCE_ID,
          title: 'Renamed',
        }),
      }),
    ],
    [
      'delete',
      new Request(
        `http://localhost/conversations/thread-a?resourceId=${OTHER_RESOURCE_ID}`,
        {
          method: 'DELETE',
        },
      ),
    ],
  ])(
    'returns 404 without leaking another resource thread from %s',
    async (_name, request) => {
      const memory = new FakeConversationMemory([makeThread()])
      const response = await createApp(memory).request(request)

      expect(response.status).toBe(404)
      expect(await json(response)).toEqual({ error: 'Conversation not found' })
      expect(memory.threads.get('thread-a')?.title).toBe('新会话')
      expect(memory.recallCalls).toBe(0)
    },
  )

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
