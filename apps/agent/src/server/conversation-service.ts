import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'

import { DEFAULT_CONTEXT_USAGE_LIMIT } from '@mastra-demo/contracts'
import type {
  ConversationDTO,
  ConversationModelConfigInput,
  ConversationMessagesPage,
  ConversationTitleKind,
} from '@mastra-demo/contracts'
import type { ConversationRuntimeConfig } from './settings-types'

const NEW_CONVERSATION_TITLE = '新会话'
const MAX_TITLE_CHARACTERS = 80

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
  buildRuntimeConfig(
    input: ConversationModelConfigInput,
  ): Promise<ConversationRuntimeConfig>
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
  const runtimeConfig = thread.metadata?.runtimeConfig as
    | ConversationRuntimeConfig
    | undefined

  return {
    id: thread.id,
    resourceId: thread.resourceId,
    title,
    titleKind,
    contextUsageLimit:
      runtimeConfig?.contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT,
    modelConfig: runtimeConfig
      ? {
          modelEntryId: runtimeConfig.modelEntryId,
          reasoningLevel: runtimeConfig.reasoningLevel ?? null,
          contextUsageLimit: runtimeConfig.contextUsageLimit,
        }
      : null,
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

  async create(
    resourceId: string,
    modelConfig?: ConversationModelConfigInput,
  ): Promise<ConversationDTO> {
    const runtimeConfig = modelConfig
      ? await this.buildRuntimeConfig(modelConfig)
      : await this.settings.getConversationRuntimeConfig()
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
    const createdAtById = new Map(
      ordered.map(message => [message.id, message.createdAt.toISOString()]),
    )

    return {
      messages: toAISdkMessages(ordered, { version: 'v7' }).map(message => ({
        ...message,
        metadata: {
          ...(message.metadata as Record<string, unknown> | undefined),
          createdAt: createdAtById.get(message.id),
        },
      })),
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

  async updateModelConfig(
    resourceId: string,
    threadId: string,
    input: ConversationModelConfigInput,
  ): Promise<ConversationDTO> {
    const thread = await this.ownedThread(resourceId, threadId)
    const runtimeConfig = await this.buildRuntimeConfig(input)
    const updated = await this.memory.updateThread({
      id: thread.id,
      metadata: { ...thread.metadata, runtimeConfig },
    })
    return toDTO(updated)
  }

  async delete(resourceId: string, threadId: string): Promise<void> {
    const thread = await this.ownedThread(resourceId, threadId)
    await this.memory.deleteThread(thread.id)
  }

  private async buildRuntimeConfig(
    input: ConversationModelConfigInput,
  ): Promise<ConversationRuntimeConfig> {
    try {
      return await this.settings.buildRuntimeConfig(input)
    } catch (cause) {
      throw new ConversationValidationError(
        cause instanceof Error ? cause.message : 'Invalid model config',
      )
    }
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
