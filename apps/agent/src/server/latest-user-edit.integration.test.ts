import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { LibSQLStore } from '@mastra/libsql'
import { Memory } from '@mastra/memory'
import type { UIMessage } from 'ai'
import { afterEach, describe, expect, it } from 'vitest'

import { replaceLatestUserMessage } from './latest-user-edit'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map(directory => rm(directory, { recursive: true, force: true })),
  )
})

describe('replaceLatestUserMessage with LibSQL', () => {
  it('removes the old user tail after persisting the edited message', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'latest-user-edit-'))
    directories.push(directory)
    const storage = new LibSQLStore({
      id: 'latest-user-edit-storage',
      url: `file:${join(directory, 'mastra.db')}`,
    })
    const memory = new Memory({
      storage,
      options: { observationalMemory: false },
    })
    await memory.createThread({
      threadId: 'thread-a',
      resourceId: 'resource-a',
      metadata: {},
    })
    await memory.saveMessages({
      messages: [
        {
          id: 'u1',
          role: 'user',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          threadId: 'thread-a',
          resourceId: 'resource-a',
          content: { format: 2, parts: [{ type: 'text', text: 'First question' }] },
        },
        {
          id: 'a1',
          role: 'assistant',
          createdAt: new Date('2026-01-01T00:00:01.000Z'),
          threadId: 'thread-a',
          resourceId: 'resource-a',
          content: { format: 2, parts: [{ type: 'text', text: 'First answer' }] },
        },
        {
          id: 'u2',
          role: 'user',
          createdAt: new Date('2026-01-01T00:00:02.000Z'),
          threadId: 'thread-a',
          resourceId: 'resource-a',
          content: { format: 2, parts: [{ type: 'text', text: 'Old question' }] },
        },
        {
          id: 'a2',
          role: 'assistant',
          createdAt: new Date('2026-01-01T00:00:03.000Z'),
          threadId: 'thread-a',
          resourceId: 'resource-a',
          content: { format: 2, parts: [{ type: 'text', text: 'Old answer' }] },
        },
      ],
    })
    const newMessage: UIMessage = {
      id: 'new-u2',
      role: 'user',
      parts: [{ type: 'text', text: 'Edited question' }],
    }

    await replaceLatestUserMessage({
      memory,
      resourceId: 'resource-a',
      threadId: 'thread-a',
      replaceFromMessageId: 'u2',
      newMessage,
    })

    const { messages } = await memory.recall({
      threadId: 'thread-a',
      perPage: false,
      orderBy: { field: 'createdAt', direction: 'ASC' },
    })
    expect(messages.map(message => message.id)).toEqual(['u1', 'a1', 'new-u2'])

    await memory.settled()
    await storage.close()
  })
})
