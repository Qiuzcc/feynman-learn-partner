import { Memory } from '@mastra/memory'
import { LibSQLStore } from '@mastra/libsql'
import { describe, expect, it } from 'vitest'

import { runConversationTitleMigration } from './conversation-title-migration'

describe('conversation title migration with LibSQL', () => {
  it('preserves thread update order and timestamps', async () => {
    const storage = new LibSQLStore({
      id: 'title-migration-order-storage',
      url: ':memory:',
    })
    const memory = new Memory({ storage, vector: false })
    const olderUpdatedAt = new Date('2026-01-01T00:00:00.000Z')
    const newerUpdatedAt = new Date('2026-01-02T00:00:00.000Z')

    await memory.saveThread({
      thread: {
        id: 'older-auto',
        resourceId: 'resource-a',
        title: 'Older preview',
        metadata: { titleSource: 'auto' },
        createdAt: olderUpdatedAt,
        updatedAt: olderUpdatedAt,
      },
    })
    await memory.saveThread({
      thread: {
        id: 'newer-manual',
        resourceId: 'resource-a',
        title: 'Manual title',
        metadata: { titleSource: 'manual', titlePinned: true },
        createdAt: newerUpdatedAt,
        updatedAt: newerUpdatedAt,
      },
    })

    await runConversationTitleMigration(memory)

    const migrated = await memory.getThreadById({ threadId: 'older-auto' })
    expect(migrated).toMatchObject({
      title: '',
      updatedAt: olderUpdatedAt,
      metadata: {
        titleSource: 'auto',
        fallbackTitle: 'Older preview',
      },
    })
    const { threads } = await memory.listThreads({
      filter: { resourceId: 'resource-a' },
      perPage: false,
      orderBy: { field: 'updatedAt', direction: 'DESC' },
    })
    expect(threads.map(thread => thread.id)).toEqual([
      'newer-manual',
      'older-auto',
    ])

    await memory.settled()
    await storage.close()
  })
})
