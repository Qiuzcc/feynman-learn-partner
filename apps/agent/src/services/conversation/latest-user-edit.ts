import { MessageList, type MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'
import type { RequestContext } from '@mastra/core/request-context'
import type { UIMessage } from 'ai'

import {
  ConversationNotFoundError,
  type ConversationMemory,
} from './conversation-service'
import { prepareObservationalMemoryForTailMutation } from '../../mastra/memory/observational-memory-maintenance'

export class LatestUserEditError extends Error {
  readonly status = 409
  readonly code = 'EDIT_TARGET_NOT_LATEST_USER'

  constructor() {
    super('Only the latest user message can be edited')
    this.name = 'LatestUserEditError'
  }
}

export async function replaceLatestUserMessage({
  memory,
  resourceId,
  threadId,
  replaceFromMessageId,
  newMessage,
  requestContext,
}: {
  memory: ConversationMemory
  resourceId: string
  threadId: string
  replaceFromMessageId: string
  newMessage: UIMessage
  requestContext?: RequestContext | undefined
}): Promise<{ thread: StorageThreadType; savedMessage: MastraDBMessage }> {
  const thread = await memory.getThreadById({ threadId, resourceId })
  if (!thread || thread.resourceId !== resourceId) {
    throw new ConversationNotFoundError()
  }

  const { messages } = await memory.recall({
    threadId,
    perPage: false,
    page: 0,
    orderBy: { field: 'createdAt', direction: 'ASC' },
    includeTotal: false,
  })
  const ordered = [...messages].sort(
    (left, right) =>
      left.createdAt.getTime() - right.createdAt.getTime() ||
      left.id.localeCompare(right.id),
  )
  const latestUserIndex = ordered.findLastIndex(
    message => message.role === 'user',
  )
  if (
    latestUserIndex < 0 ||
    ordered[latestUserIndex]?.id !== replaceFromMessageId
  ) {
    throw new LatestUserEditError()
  }

  const retainedMessages = ordered.slice(0, latestUserIndex)
  const deletedMessages = ordered.slice(latestUserIndex)
  await prepareObservationalMemoryForTailMutation({
    memory,
    threadId,
    resourceId,
    retainedMessages,
    deletedMessages,
    requestContext,
  })

  const messageList = new MessageList({ threadId, resourceId })
  messageList.add(newMessage, 'user')
  const savedMessage = messageList.get.input.db()[0]
  if (!savedMessage) throw new Error('Failed to convert edited user message')

  const metadata = newMessage.metadata as
    | Record<string, unknown>
    | undefined
  const createdAt = metadata?.createdAt
  if (typeof createdAt === 'string' && !Number.isNaN(Date.parse(createdAt))) {
    savedMessage.createdAt = new Date(createdAt)
  }

  await memory.saveMessages({ messages: [savedMessage] })
  try {
    await memory.deleteMessages(deletedMessages.map(message => message.id))
  } catch (error) {
    try {
      await memory.deleteMessages([savedMessage.id])
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        'Failed to delete old tail and roll back edited message',
      )
    }
    throw error
  }

  return { thread, savedMessage }
}
