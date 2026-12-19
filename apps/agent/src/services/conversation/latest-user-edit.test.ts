import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'
import type { UIMessage } from 'ai'
import { describe, expect, it, vi } from 'vitest'

import type { ConversationMemory } from './conversation-service'
import { replaceLatestUserMessage } from './latest-user-edit'

function dbMessage(
  id: string,
  role: 'user' | 'assistant',
  second: number,
): MastraDBMessage {
  return {
    id,
    role,
    createdAt: new Date(`2026-01-01T00:00:0${second}.000Z`),
    threadId: 'thread-a',
    resourceId: 'resource-a',
    content: { format: 2, parts: [{ type: 'text', text: id }] },
  }
}

function thread(): StorageThreadType {
  return {
    id: 'thread-a',
    resourceId: 'resource-a',
    title: 'Thread',
    metadata: {},
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  }
}

function newMessage(): UIMessage {
  return {
    id: 'new-u2',
    role: 'user',
    parts: [{ type: 'text', text: 'Edited question' }],
    metadata: { createdAt: '2026-01-01T00:00:05.000Z' },
  }
}

function fakeMemory(messages: MastraDBMessage[]) {
  const calls: string[] = []
  const memory = {
    getThreadById: vi.fn(async () => thread()),
    recall: vi.fn(async () => ({ messages, hasMore: false })),
    saveMessages: vi.fn(async () => {
      calls.push('save')
    }),
    deleteMessages: vi.fn(async () => {
      calls.push('delete')
    }),
  } as unknown as ConversationMemory
  return { memory, calls }
}

describe('replaceLatestUserMessage', () => {
  it('saves the edited user message before deleting the old tail', async () => {
    const { memory, calls } = fakeMemory([
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
      dbMessage('u2', 'user', 2),
      dbMessage('a2', 'assistant', 3),
    ])

    const result = await replaceLatestUserMessage({
      memory,
      resourceId: 'resource-a',
      threadId: 'thread-a',
      replaceFromMessageId: 'u2',
      newMessage: newMessage(),
    })

    expect(calls).toEqual(['save', 'delete'])
    expect(memory.saveMessages).toHaveBeenCalledWith({
      messages: [
        expect.objectContaining({
          id: 'new-u2',
          threadId: 'thread-a',
          resourceId: 'resource-a',
          createdAt: new Date('2026-01-01T00:00:05.000Z'),
        }),
      ],
    })
    expect(memory.deleteMessages).toHaveBeenCalledWith(['u2', 'a2'])
    expect(result.savedMessage.id).toBe('new-u2')
  })

  it('rolls back the newly saved message when deleting the old tail fails', async () => {
    const { memory, calls } = fakeMemory([
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
      dbMessage('u2', 'user', 2),
      dbMessage('a2', 'assistant', 3),
    ])
    vi.mocked(memory.deleteMessages)
      .mockImplementationOnce(async () => {
        calls.push('delete-failed')
        throw new Error('delete failed')
      })
      .mockImplementationOnce(async () => {
        calls.push('rollback')
      })

    await expect(
      replaceLatestUserMessage({
        memory,
        resourceId: 'resource-a',
        threadId: 'thread-a',
        replaceFromMessageId: 'u2',
        newMessage: newMessage(),
      }),
    ).rejects.toThrow('delete failed')

    expect(calls).toEqual(['save', 'delete-failed', 'rollback'])
    expect(memory.deleteMessages).toHaveBeenLastCalledWith(['new-u2'])
  })

  it('rejects a target that is not the latest user message', async () => {
    const { memory, calls } = fakeMemory([
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
      dbMessage('u2', 'user', 2),
      dbMessage('a2', 'assistant', 3),
      dbMessage('u3', 'user', 4),
    ])

    await expect(
      replaceLatestUserMessage({
        memory,
        resourceId: 'resource-a',
        threadId: 'thread-a',
        replaceFromMessageId: 'u2',
        newMessage: newMessage(),
      }),
    ).rejects.toMatchObject({ status: 409 })

    expect(calls).toEqual([])
  })

  it('supports editing the only user message with an empty retained prefix', async () => {
    const { memory, calls } = fakeMemory([
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
    ])

    await replaceLatestUserMessage({
      memory,
      resourceId: 'resource-a',
      threadId: 'thread-a',
      replaceFromMessageId: 'u1',
      newMessage: { ...newMessage(), id: 'new-u1' },
    })

    expect(calls).toEqual(['save', 'delete'])
    expect(memory.deleteMessages).toHaveBeenCalledWith(['u1', 'a1'])
  })

  it('does not mutate history when the target is stale or missing', async () => {
    const { memory, calls } = fakeMemory([
      dbMessage('u1', 'user', 0),
      dbMessage('a1', 'assistant', 1),
    ])

    await expect(
      replaceLatestUserMessage({
        memory,
        resourceId: 'resource-a',
        threadId: 'thread-a',
        replaceFromMessageId: 'missing',
        newMessage: newMessage(),
      }),
    ).rejects.toMatchObject({ status: 409 })

    expect(calls).toEqual([])
  })
})
