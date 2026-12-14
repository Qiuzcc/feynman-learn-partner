import type { MastraDBMessage } from '@mastra/core/agent'
import type { ObservationalMemoryRecord } from '@mastra/core/storage'
import type { Memory } from '@mastra/memory'

type OmMemory = {
  omEngine?: Memory['omEngine']
}

type RebuildInput = {
  memory: OmMemory
  threadId: string
  resourceId: string
  messages: readonly MastraDBMessage[]
}

export function stripObservationalMemoryMarkers(
  messages: readonly MastraDBMessage[],
): MastraDBMessage[] {
  return messages.map(message => ({
    ...message,
    content: {
      ...message.content,
      parts: message.content.parts.filter(
        part => !part.type.startsWith('data-om-observation-'),
      ),
    },
  }))
}

export function deletedTailAffectsObservationalMemory(
  record: ObservationalMemoryRecord | null,
  deletedMessages: readonly MastraDBMessage[],
): boolean {
  if (!record || deletedMessages.length === 0) return false

  const observedIds = new Set(record.observedMessageIds ?? [])
  const bufferedIds = new Set(record.bufferedMessageIds ?? [])
  for (const chunk of record.bufferedObservationChunks ?? []) {
    for (const id of chunk.messageIds ?? []) bufferedIds.add(id)
  }

  return deletedMessages.some(message => {
    if (observedIds.has(message.id) || bufferedIds.has(message.id)) return true
    return Boolean(
      record.lastObservedAt &&
        message.createdAt.getTime() <= record.lastObservedAt.getTime(),
    )
  })
}

export async function rebuildObservationalMemoryFromMessages({
  memory,
  threadId,
  resourceId,
  messages,
}: RebuildInput): Promise<void> {
  const om = await memory.omEngine
  if (!om) return
  const sanitizedMessages = stripObservationalMemoryMarkers(messages)
  if (sanitizedMessages.length === 0) return
  await om.observe({
    threadId,
    resourceId,
    messages: sanitizedMessages,
    force: true,
  })
}

export async function prepareObservationalMemoryForTailMutation({
  memory,
  threadId,
  resourceId,
  retainedMessages,
  deletedMessages,
}: Omit<RebuildInput, 'messages'> & {
  retainedMessages: readonly MastraDBMessage[]
  deletedMessages: readonly MastraDBMessage[]
}): Promise<void> {
  const om = await memory.omEngine
  if (!om) return
  const record = await om.getRecord(threadId, resourceId)
  if (!record || !deletedTailAffectsObservationalMemory(record, deletedMessages)) {
    return
  }

  const snapshot = structuredClone(record)
  await om.clear(threadId, resourceId)
  try {
    await rebuildObservationalMemoryFromMessages({
      memory,
      threadId,
      resourceId,
      messages: retainedMessages,
    })
  } catch (error) {
    const restore = {
      ...snapshot,
      isObserving: false,
      isReflecting: false,
      isBufferingObservation: false,
      isBufferingReflection: false,
    }
    try {
      await om.getStorage().insertObservationalMemoryRecord(restore)
    } catch (restoreError) {
      throw new AggregateError(
        [error, restoreError],
        'Failed to rebuild and restore observational memory',
      )
    }
    throw error
  }
}

export async function rebuildClonedThreadObservationalMemory({
  memory,
  threadId,
  resourceId,
  messages,
}: RebuildInput): Promise<void> {
  const om = await memory.omEngine
  if (!om) return
  await om.clear(threadId, resourceId)
  await rebuildObservationalMemoryFromMessages({
    memory,
    threadId,
    resourceId,
    messages,
  })
}
