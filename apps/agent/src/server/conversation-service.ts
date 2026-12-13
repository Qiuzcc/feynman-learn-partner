import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'

import type {
  ConversationDTO,
  ConversationMessagesPage,
  ConversationTitleKind,
} from '@mastra-demo/contracts'
import type { ConversationRuntimeConfig } from './settings-types'

const NEW_CONVERSATION_TITLE = '新会话'
const MAX_TITLE_CHARACTERS = 80
const AUTO_TITLE_CHARACTERS = 30

export type ConversationMemory = {
  listThreads(args: {
    filter: { resourceId: string }
    perPage: false
    orderBy: { field: 'updatedAt'; direction: 'DESC' }
  }): Promise<{ threads: StorageThreadType[] }>
  createThread(args: {
    resourceId: string
    threadId?: string
    title?: string
    metadata?: Record<string, unknown>
  }): Promise<StorageThreadType>
  getThreadById(args: {
    threadId: string
    resourceId?: string
  }): Promise<StorageThreadType | null>
  updateThread(args: {
    id: string
    title?: string
    metadata?: Record<string, unknown>
  }): Promise<StorageThreadType>
  deleteThread(threadId: string): Promise<void>
  recall(args: {
    threadId: string
    perPage?: number | false
    page?: number
    orderBy?: { field: 'createdAt'; direction: 'ASC' | 'DESC' }
    filter?: { dateRange?: { end?: Date; endExclusive?: boolean } }
    includeTotal?: boolean
  }): Promise<{ messages: MastraDBMessage[]; hasMore: boolean }>
}

export type ConversationSettingsProvider = {
  getConversationRuntimeConfig(): Promise<ConversationRuntimeConfig>
}

export class ConversationConfigurationError extends Error {
  readonly status = 409

  constructor() {
    super('请先在设置页配置默认模型')
    this.name = 'ConversationConfigurationError'
  }
}

export class ConversationNotFoundError extends Error {
  readonly status = 404

  constructor() {
    super('Conversation not found')
    this.name = 'ConversationNotFoundError'
  }
}

export class ConversationValidationError extends Error {
  readonly status = 400

  constructor(message: string) {
    super(message)
    this.name = 'ConversationValidationError'
  }
}

function toDTO(thread: StorageThreadType): ConversationDTO {
  const fallbackTitle =
    typeof thread.metadata?.fallbackTitle === 'string'
      ? thread.metadata.fallbackTitle
      : ''
  const titleKind: ConversationTitleKind =
    thread.metadata?.titleSource === 'manual'
      ? 'manual'
      : thread.title
        ? 'generated'
        : fallbackTitle
          ? 'preview'
          : 'none'
  const title =
    titleKind === 'manual' || titleKind === 'generated'
      ? (thread.title ?? NEW_CONVERSATION_TITLE)
      : titleKind === 'preview'
        ? fallbackTitle
        : NEW_CONVERSATION_TITLE

  return {
    id: thread.id,
    resourceId: thread.resourceId,
    title,
    titleKind,
    createdAt: new Date(thread.createdAt).toISOString(),
    updatedAt: new Date(thread.updatedAt).toISOString(),
  }
}

export class ConversationService {
  constructor(
    private readonly memory: ConversationMemory,
    private readonly settings: ConversationSettingsProvider,
  ) {}

  async list(resourceId: string): Promise<ConversationDTO[]> {
    const { threads } = await this.memory.listThreads({
      filter: { resourceId },
      perPage: false,
      orderBy: { field: 'updatedAt', direction: 'DESC' },
    })

    return threads
      .filter(thread => thread.resourceId === resourceId)
      .sort(
        (left, right) =>
          new Date(right.updatedAt).getTime() -
          new Date(left.updatedAt).getTime(),
      )
      .map(toDTO)
  }

  async create(resourceId: string): Promise<ConversationDTO> {
    const runtimeConfig = await this.settings.getConversationRuntimeConfig()
    const created = await this.memory.createThread({
      threadId: crypto.randomUUID(),
      resourceId,
      metadata: { titleSource: 'auto', runtimeConfig },
    })
    return toDTO(created)
  }

  async get(resourceId: string, threadId: string): Promise<ConversationDTO> {
    return toDTO(await this.ownedThread(resourceId, threadId))
  }

  async messages(
    resourceId: string,
    threadId: string,
    options: { limit?: number; before?: Date } = {},
  ): Promise<ConversationMessagesPage> {
    await this.ownedThread(resourceId, threadId)
    const limit = options.limit ?? 50
    const { messages, hasMore } = await this.memory.recall({
      threadId,
      perPage: limit,
      page: 0,
      orderBy: { field: 'createdAt', direction: 'DESC' },
      ...(options.before
        ? { filter: { dateRange: { end: options.before, endExclusive: true } } }
        : {}),
      includeTotal: false,
    })
    const ordered = [...messages].sort(
      (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
    )
    const oldest = ordered[0]

    return {
      messages: toAISdkMessages(ordered, { version: 'v7' }),
      hasMore,
      nextCursor: hasMore && oldest ? oldest.createdAt.toISOString() : null,
    }
  }

  async rename(
    resourceId: string,
    threadId: string,
    title: string,
  ): Promise<ConversationDTO> {
    const thread = await this.ownedThread(resourceId, threadId)
    const normalized = title.trim()
    const length = Array.from(normalized).length

    if (length < 1 || length > MAX_TITLE_CHARACTERS) {
      throw new ConversationValidationError(
        'Title must contain 1-80 characters',
      )
    }

    const updated = await this.memory.updateThread({
      id: thread.id,
      title: normalized,
      metadata: {
        ...thread.metadata,
        titleSource: 'manual',
        titlePinned: true,
        fallbackTitle: undefined,
      },
    })
    return toDTO(updated)
  }

  async ensureAutoTitle(
    resourceId: string,
    threadId: string,
    firstUserText: string,
  ): Promise<ConversationDTO> {
    const thread = await this.ownedThread(resourceId, threadId)
    const text = firstUserText.trim()

    if (
      text.length === 0 ||
      thread.metadata?.titleSource === 'manual' ||
      thread.title !== NEW_CONVERSATION_TITLE
    ) {
      return toDTO(thread)
    }

    const updated = await this.memory.updateThread({
      id: thread.id,
      title: Array.from(text).slice(0, AUTO_TITLE_CHARACTERS).join(''),
      metadata: { ...thread.metadata, titleSource: 'auto' },
    })
    return toDTO(updated)
  }

  async delete(resourceId: string, threadId: string): Promise<void> {
    const thread = await this.ownedThread(resourceId, threadId)
    await this.memory.deleteThread(thread.id)
  }

  private async ownedThread(
    resourceId: string,
    threadId: string,
  ): Promise<StorageThreadType> {
    const thread = await this.memory.getThreadById({ threadId })
    if (!thread || thread.resourceId !== resourceId) {
      throw new ConversationNotFoundError()
    }
    return thread
  }
}
