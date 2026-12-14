import { describe, expect, it, vi } from 'vitest'

import type { MastraDBMessage } from '@mastra/core/agent'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'
import type { StorageThreadType } from '@mastra/core/memory'

import {
  ConversationConfigurationError,
  ConversationNotFoundError,
  ConversationService,
  ConversationValidationError,
  type ConversationMemory,
} from './conversation-service'
import type { ConversationRuntimeConfig } from './settings-types'

const RESOURCE_ID = 'resource-a'
const OTHER_RESOURCE_ID = 'resource-b'
const RUNTIME_CONFIG: ConversationRuntimeConfig = {
  modelEntryId: 'model-a',
  connectionId: 'connection-a',
  providerId: 'openai',
  providerName: 'OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  modelId: 'gpt-4o-mini',
  reasoningLevel: 'standard',
  contextUsageLimit: 200_000,
}
const SETTINGS = {
  getConversationRuntimeConfig: async () => RUNTIME_CONFIG,
  buildRuntimeConfig: vi.fn(async (input: {
    modelEntryId: string
    reasoningLevel?: 'off' | 'standard' | 'deep'
    contextUsageLimit: number | null
  }): Promise<ConversationRuntimeConfig> => ({
    ...RUNTIME_CONFIG,
    modelEntryId: input.modelEntryId,
    ...(input.reasoningLevel ? { reasoningLevel: input.reasoningLevel } : {}),
    contextUsageLimit: input.contextUsageLimit,
  })),
}

function thread(overrides: Partial<StorageThreadType> = {}): StorageThreadType {
  return {
    id: 'thread-a',
    resourceId: RESOURCE_ID,
    title: '新会话',
    metadata: {
      titleSource: 'auto',
      preserved: true,
      runtimeConfig: RUNTIME_CONFIG,
    },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
}

function message(id: string, createdAt: string): MastraDBMessage {
  return {
    id,
    role: 'user',
    createdAt: new Date(createdAt),
    threadId: 'thread-a',
    resourceId: RESOURCE_ID,
    content: {
      format: 2,
      parts: [{ type: 'text', text: `Message ${id}` }],
    },
  }
}

function seeded(): FakeConversationMemory {
  const memory = new FakeConversationMemory([thread()])
  memory.messages.set('thread-a', [
    message('m0', '2026-01-01T00:00:00.000Z'),
    message('m1', '2026-01-01T00:00:01.000Z'),
    message('m2', '2026-01-01T00:00:02.000Z'),
  ])
  return memory
}

class FakeConversationMemory implements ConversationMemory {
  readonly threads = new Map<string, StorageThreadType>()
  readonly messages = new Map<string, MastraDBMessage[]>()
  recallCalls = 0
  lastRecallArgs: Parameters<ConversationMemory['recall']>[0] | undefined

  constructor(initialThreads: StorageThreadType[] = []) {
    for (const item of initialThreads) this.threads.set(item.id, item)
  }

  async listThreads() {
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
    const created = thread({
      id: input.threadId ?? crypto.randomUUID(),
      resourceId: input.resourceId,
      title: input.title ?? '',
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
      id: `fork-${message.id}`,
      threadId: 'thread-fork',
    }))
    const clonedThread = thread({
      id: 'thread-fork',
      title: input.title ?? '',
      metadata: input.metadata ?? {},
    })
    this.threads.set(clonedThread.id, clonedThread)
    this.messages.set(clonedThread.id, clonedMessages)
    return { thread: clonedThread, clonedMessages }
  }

  async saveMessages({ messages }: { messages: MastraDBMessage[] }) {
    const threadId = messages[0]?.threadId ?? ''
    this.messages.set(threadId, [
      ...(this.messages.get(threadId) ?? []),
      ...messages,
    ])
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

describe('ConversationService', () => {
  it('writes model config while preserving other metadata', async () => {
    const memory = seeded()
    const service = new ConversationService(memory, SETTINGS)
    const updated = await service.updateModelConfig(RESOURCE_ID, 'thread-a', {
      modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000,
    })
    expect(memory.threads.get('thread-a')?.metadata).toMatchObject({
      titleSource: 'auto', preserved: true,
      runtimeConfig: { modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000 },
    })
    expect(updated.modelConfig).toEqual({ modelEntryId: 'model-b', reasoningLevel: 'deep', contextUsageLimit: 400_000 })
  })

  it('rejects model config updates for another resource', async () => {
    const service = new ConversationService(seeded(), SETTINGS)
    await expect(service.updateModelConfig(OTHER_RESOURCE_ID, 'thread-a', {
      modelEntryId: 'model-b', contextUsageLimit: null,
    })).rejects.toBeInstanceOf(ConversationNotFoundError)
  })

  it('translates model config construction failures to validation errors', async () => {
    const service = new ConversationService(seeded(), {
      ...SETTINGS,
      buildRuntimeConfig: async () => { throw new Error('Model not found') },
    })
    await expect(service.updateModelConfig(RESOURCE_ID, 'thread-a', {
      modelEntryId: 'missing', contextUsageLimit: null,
    })).rejects.toMatchObject({ status: 400, message: 'Model not found' })
  })

  it('uses an explicit model config at creation and defaults otherwise', async () => {
    const memory = new FakeConversationMemory()
    const service = new ConversationService(memory, SETTINGS)
    await service.create(RESOURCE_ID, { modelEntryId: 'model-b', contextUsageLimit: null })
    expect(SETTINGS.buildRuntimeConfig).toHaveBeenCalledWith({ modelEntryId: 'model-b', contextUsageLimit: null })
    await service.create(RESOURCE_ID)
    expect(memory.threads.size).toBe(2)
  })

  it('returns null model config for a legacy thread', async () => {
    const service = new ConversationService(new FakeConversationMemory([
      thread({ metadata: { titleSource: 'auto' } }),
    ]), SETTINGS)
    expect((await service.get(RESOURCE_ID, 'thread-a')).modelConfig).toBeNull()
  })

  it('creates a server-generated conversation with an automatic title source and runtime snapshot', async () => {
    const memory = new FakeConversationMemory()
    const service = new ConversationService(memory, SETTINGS)

    const created = await service.create(RESOURCE_ID)

    expect(created).toMatchObject({
      resourceId: RESOURCE_ID,
      title: '新会话',
      titleKind: 'none',
      contextUsageLimit: 200_000,
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    })
    expect(memory.threads.get(created.id)?.title).toBe('')
    expect(created.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(memory.threads.get(created.id)?.metadata).toEqual({
      titleSource: 'auto',
      runtimeConfig: RUNTIME_CONFIG,
    })
    expect(
      JSON.stringify(memory.threads.get(created.id)?.metadata),
    ).not.toMatch(/api[Kk]ey|sk-/)
  })

  it('uses the persisted message preview before a real title exists', async () => {
    const memory = new FakeConversationMemory([
      thread({
        title: '',
        metadata: {
          titleSource: 'auto',
          fallbackTitle: 'Preview title',
          runtimeConfig: RUNTIME_CONFIG,
        },
      }),
    ])
    const service = new ConversationService(memory, SETTINGS)

    await expect(service.get(RESOURCE_ID, 'thread-a')).resolves.toMatchObject({
      title: 'Preview title',
      titleKind: 'preview',
    })
  })

  it('marks a persisted automatic title as generated', async () => {
    const memory = new FakeConversationMemory([
      thread({
        title: 'Generated title',
        metadata: { titleSource: 'generated', titlePinned: false },
      }),
    ])
    const service = new ConversationService(memory, SETTINGS)

    await expect(service.get(RESOURCE_ID, 'thread-a')).resolves.toMatchObject({
      title: 'Generated title',
      titleKind: 'generated',
    })
  })

  it('keeps a manual title even when it matches the default label', async () => {
    const memory = new FakeConversationMemory([
      thread({
        title: '新会话',
        metadata: { titleSource: 'manual', titlePinned: true },
      }),
    ])
    const service = new ConversationService(memory, SETTINGS)

    await expect(service.get(RESOURCE_ID, 'thread-a')).resolves.toMatchObject({
      title: '新会话',
      titleKind: 'manual',
    })
  })

  it('treats an unmarked historical title as an existing generated title', async () => {
    const memory = new FakeConversationMemory([
      thread({ title: 'Legacy title', metadata: {} }),
    ])
    const service = new ConversationService(memory, SETTINGS)

    await expect(service.get(RESOURCE_ID, 'thread-a')).resolves.toMatchObject({
      title: 'Legacy title',
      titleKind: 'generated',
    })
  })

  it('preserves an omitted reasoning level in a custom model snapshot', async () => {
    const memory = new FakeConversationMemory()
    const runtimeConfig: ConversationRuntimeConfig = {
      modelEntryId: 'custom-model',
      connectionId: 'custom-connection',
      providerId: 'custom',
      providerName: 'Custom',
      baseUrl: 'https://example.com/v1',
      modelId: 'custom-model',
      contextUsageLimit: null,
    }
    const service = new ConversationService(memory, {
      ...SETTINGS,
      getConversationRuntimeConfig: async () => runtimeConfig,
    })

    const created = await service.create(RESOURCE_ID)

    expect(created.contextUsageLimit).toBe(128_000)
    expect(memory.threads.get(created.id)?.metadata).toEqual({
      titleSource: 'auto',
      runtimeConfig,
    })
    expect(
      (
        memory.threads.get(created.id)?.metadata?.runtimeConfig as
          ConversationRuntimeConfig | undefined
      )?.reasoningLevel,
    ).toBeUndefined()
  })

  it('rejects creation without a default model before writing a thread', async () => {
    const memory = new FakeConversationMemory()
    const service = new ConversationService(memory, {
      ...SETTINGS,
      getConversationRuntimeConfig: async () => {
        throw new ConversationConfigurationError()
      },
    })

    await expect(service.create(RESOURCE_ID)).rejects.toMatchObject({
      name: 'ConversationConfigurationError',
      status: 409,
    })
    expect(memory.threads.size).toBe(0)
  })

  it('lists only the resource conversations from newest update to oldest', async () => {
    const memory = new FakeConversationMemory([
      thread({ id: 'older', updatedAt: new Date('2026-01-01T00:00:00.000Z') }),
      thread({ id: 'newer', updatedAt: new Date('2026-01-05T00:00:00.000Z') }),
      thread({ id: 'other', resourceId: OTHER_RESOURCE_ID }),
    ])
    const service = new ConversationService(memory, SETTINGS)

    await expect(service.list(RESOURCE_ID)).resolves.toEqual([
      expect.objectContaining({ id: 'newer' }),
      expect.objectContaining({ id: 'older' }),
    ])
  })

  it.each([
    [
      'get',
      (service: ConversationService) =>
        service.get(OTHER_RESOURCE_ID, 'thread-a'),
    ],
    [
      'messages',
      (service: ConversationService) =>
        service.messages(OTHER_RESOURCE_ID, 'thread-a'),
    ],
    [
      'rename',
      (service: ConversationService) =>
        service.rename(OTHER_RESOURCE_ID, 'thread-a', 'Renamed'),
    ],
    [
      'delete',
      (service: ConversationService) =>
        service.delete(OTHER_RESOURCE_ID, 'thread-a'),
    ],
  ])('hides another resource thread from %s', async (_name, operation) => {
    const memory = new FakeConversationMemory([thread()])
    const service = new ConversationService(memory, SETTINGS)

    await expect(operation(service)).rejects.toBeInstanceOf(
      ConversationNotFoundError,
    )
    expect(memory.threads.get('thread-a')?.title).toBe('新会话')
    expect(memory.recallCalls).toBe(0)
  })

  it('hides a missing thread', async () => {
    const service = new ConversationService(
      new FakeConversationMemory(),
      SETTINGS,
    )

    await expect(service.get(RESOURCE_ID, 'missing')).rejects.toBeInstanceOf(
      ConversationNotFoundError,
    )
  })

  it('pages history from newest to oldest and returns the oldest cursor', async () => {
    const memory = seeded()
    const service = new ConversationService(memory, SETTINGS)

    const page = await service.messages(RESOURCE_ID, 'thread-a', { limit: 2 })

    expect(page.messages.map(item => item.id)).toEqual(['m1', 'm2'])
    expect(page).toMatchObject({
      hasMore: true,
      nextCursor: '2026-01-01T00:00:01.000Z',
    })
  })

  it('loads older pages with an exclusive end cursor', async () => {
    const memory = seeded()
    const service = new ConversationService(memory, SETTINGS)

    const page = await service.messages(RESOURCE_ID, 'thread-a', {
      limit: 2,
      before: new Date('2026-01-01T00:00:01.000Z'),
    })

    expect(page.messages.map(item => item.id)).toEqual(['m0'])
    expect(page).toMatchObject({ hasMore: false, nextCursor: null })
  })

  it('omits the date filter on the first page', async () => {
    const memory = seeded()
    const service = new ConversationService(memory, SETTINGS)

    await service.messages(RESOURCE_ID, 'thread-a')

    expect(memory.lastRecallArgs).toMatchObject({
      perPage: 50,
      page: 0,
      orderBy: { field: 'createdAt', direction: 'DESC' },
      includeTotal: false,
    })
    expect(memory.lastRecallArgs?.filter).toBeUndefined()
  })

  it('renames with trimmed Unicode text and preserves metadata', async () => {
    const memory = new FakeConversationMemory([
      thread({
        title: '',
        metadata: {
          titleSource: 'auto',
          fallbackTitle: 'Preview title',
          preserved: true,
          runtimeConfig: RUNTIME_CONFIG,
        },
      }),
    ])
    const service = new ConversationService(memory, SETTINGS)

    const renamed = await service.rename(
      RESOURCE_ID,
      'thread-a',
      '  我的长期计划  ',
    )

    expect(renamed).toMatchObject({
      title: '我的长期计划',
      titleKind: 'manual',
    })
    expect(memory.threads.get('thread-a')?.metadata).toEqual({
      titleSource: 'manual',
      titlePinned: true,
      preserved: true,
      runtimeConfig: RUNTIME_CONFIG,
    })
  })

  it.each([
    ['blank title', '   '],
    ['title over 80 code points', 'a'.repeat(81)],
  ])('rejects a %s', async (_name, title) => {
    const service = new ConversationService(
      new FakeConversationMemory([thread()]),
      SETTINGS,
    )

    await expect(
      service.rename(RESOURCE_ID, 'thread-a', title),
    ).rejects.toBeInstanceOf(ConversationValidationError)
  })

  it('accepts a title of exactly 80 Unicode code points', async () => {
    const service = new ConversationService(
      new FakeConversationMemory([thread()]),
      SETTINGS,
    )

    await expect(
      service.rename(RESOURCE_ID, 'thread-a', '😀'.repeat(80)),
    ).resolves.toMatchObject({ title: '😀'.repeat(80) })
  })

  it('deletes an owned conversation and its messages', async () => {
    const memory = new FakeConversationMemory([thread()])
    memory.messages.set('thread-a', [])
    const service = new ConversationService(memory, SETTINGS)

    await service.delete(RESOURCE_ID, 'thread-a')

    expect(memory.threads.has('thread-a')).toBe(false)
    expect(memory.messages.has('thread-a')).toBe(false)
  })

  it('converts a persisted Mastra error part to its AI SDK v7 shape', () => {
    const [message] = toAISdkMessages(
      [
        {
          id: 'message-error',
          role: 'assistant',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          threadId: 'thread-a',
          resourceId: RESOURCE_ID,
          content: {
            format: 2,
            parts: [
              {
                type: 'error',
                error: { name: 'Error', message: 'Model unavailable' },
              },
            ],
          },
        },
      ],
      { version: 'v7' },
    )

    expect(message?.parts).toEqual([
      {
        type: 'error',
        error: { name: 'Error', message: 'Model unavailable' },
      },
    ])
  })

  it('returns AI SDK v7 history with text and tool parts', async () => {
    const memory = new FakeConversationMemory([thread()])
    memory.messages.set('thread-a', [
      {
        id: 'message-user',
        role: 'user',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        threadId: 'thread-a',
        resourceId: RESOURCE_ID,
        content: {
          format: 2,
          parts: [{ type: 'text', text: 'Search for DeepSeek news' }],
        },
      },
      {
        id: 'message-assistant',
        role: 'assistant',
        createdAt: new Date('2026-01-01T00:00:01.000Z'),
        threadId: 'thread-a',
        resourceId: RESOURCE_ID,
        content: {
          format: 2,
          parts: [
            {
              type: 'tool-invocation',
              toolInvocation: {
                state: 'result',
                toolCallId: 'call-1',
                toolName: 'web-search',
                args: { query: 'DeepSeek news' },
                result: { results: [] },
              },
            },
          ],
        },
      },
    ])
    const service = new ConversationService(memory, SETTINGS)

    const page = await service.messages(RESOURCE_ID, 'thread-a')

    expect(page.messages).toHaveLength(2)
    expect(page.messages[0]).toMatchObject({
      id: 'message-user',
      role: 'user',
      parts: [{ type: 'text', text: 'Search for DeepSeek news' }],
      metadata: { createdAt: '2026-01-01T00:00:00.000Z' },
    })
    expect(page.messages[1]).toMatchObject({
      id: 'message-assistant',
      role: 'assistant',
      metadata: { createdAt: '2026-01-01T00:00:01.000Z' },
    })
    expect(page.messages[1]?.parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-web-search',
        toolCallId: 'call-1',
        state: 'output-available',
        input: { query: 'DeepSeek news' },
        output: { results: [] },
      }),
    )
    expect(memory.recallCalls).toBe(1)
  })
})
