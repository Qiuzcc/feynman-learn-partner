import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'
import type {
  StorageCloneThreadInput,
  StorageCloneThreadOutput,
} from '@mastra/core/storage'
import type { ObservationalMemory } from '@mastra/memory/processors'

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
  cloneThread(args: StorageCloneThreadInput): Promise<StorageCloneThreadOutput>
  saveMessages(args: { messages: MastraDBMessage[] }): Promise<unknown>
  deleteMessages(messageIds: string[]): Promise<void>
  omEngine?: Promise<ObservationalMemory | null>
  recall(args: {
    threadId: string
    perPage?: number | false
    page?: number
    orderBy?: { field: 'createdAt'; direction: 'ASC' | 'DESC' }
    filter?: { dateRange?: { end?: Date; endExclusive?: boolean } }
    includeTotal?: boolean
  }): Promise<{ messages: MastraDBMessage[]; hasMore: boolean }>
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
