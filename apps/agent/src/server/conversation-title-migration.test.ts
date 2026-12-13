import type { StorageThreadType } from '@mastra/core/memory'
import { describe, expect, it } from 'vitest'

import {
  runConversationTitleMigration,
  type ConversationTitleMigrationMemory,
} from './conversation-title-migration'

function thread(
  id: string,
  title: string,
  metadata: Record<string, unknown> = {},
): StorageThreadType {
  return {
    id,
    resourceId: 'resource-a',
    title,
    metadata,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  }
}

function fakeMemory(initialThreads: StorageThreadType[]) {
  const threads = new Map(initialThreads.map(item => [item.id, { ...item }]))
  const updates: Array<
    Parameters<ConversationTitleMigrationMemory['saveThread']>[0]['thread']
  > = []
  const memory: ConversationTitleMigrationMemory = {
    listThreads: async () => ({
      threads: [...threads.values()],
      total: threads.size,
      page: 0,
      perPage: false,
      hasMore: false,
    }),
    saveThread: async input => {
      const updated = input.thread
      const metadata = { ...updated.metadata }
      if (metadata.fallbackTitle === undefined) delete metadata.fallbackTitle
      const stored = { ...updated, metadata }
      updates.push(stored)
      threads.set(stored.id, stored)
      return stored
    },
  }
  return { memory, threads, updates }
}

describe('conversation title migration', () => {
  it('preserves manual and generated titles', async () => {
    const manual = thread('manual', 'Manual title', {
      titleSource: 'manual',
      titlePinned: true,
    })
    const generated = thread('generated', 'Generated title', {
      titleSource: 'generated',
      titlePinned: false,
    })
    const { memory, updates } = fakeMemory([manual, generated])

    await runConversationTitleMigration(memory)

    expect(updates).toEqual([])
  })

  it('moves legacy automatic titles into the preview slot', async () => {
    const legacy = thread('legacy', 'Legacy preview', {
      titleSource: 'auto',
      runtimeConfig: { connectionId: 'connection-a' },
    })
    const { memory, threads, updates } = fakeMemory([legacy])

    await runConversationTitleMigration(memory)

    expect(updates).toHaveLength(1)
    expect(threads.get('legacy')).toMatchObject({
      title: '',
      metadata: {
        titleSource: 'auto',
        fallbackTitle: 'Legacy preview',
        runtimeConfig: { connectionId: 'connection-a' },
      },
    })
  })

  it('clears placeholder titles without creating a preview', async () => {
    const autoPlaceholder = thread('auto-placeholder', '新会话', {
      titleSource: 'auto',
    })
    const unmarkedPlaceholder = thread('unmarked-placeholder', '新会话')
    const unmarkedReal = thread('unmarked-real', 'Legacy real title')
    const { memory, threads, updates } = fakeMemory([
      autoPlaceholder,
      unmarkedPlaceholder,
      unmarkedReal,
    ])

    await runConversationTitleMigration(memory)

    expect(updates.map(update => update.id).sort()).toEqual([
      'auto-placeholder',
      'unmarked-placeholder',
    ])
    expect(threads.get('auto-placeholder')).toMatchObject({
      title: '',
      metadata: { titleSource: 'auto' },
    })
    expect(threads.get('auto-placeholder')?.metadata).not.toHaveProperty(
      'fallbackTitle',
    )
    expect(threads.get('unmarked-placeholder')).toMatchObject({
      title: '',
      metadata: { titleSource: 'auto' },
    })
    expect(threads.get('unmarked-real')).toMatchObject({
      title: 'Legacy real title',
      metadata: {},
    })
  })

  it('is idempotent for migrated previews and protected titles', async () => {
    const preview = thread('preview', '', {
      titleSource: 'auto',
      fallbackTitle: 'Preview title',
    })
    const manual = thread('manual', 'Manual title', {
      titleSource: 'manual',
      titlePinned: true,
    })
    const { memory, updates } = fakeMemory([preview, manual])

    await runConversationTitleMigration(memory)
    await runConversationTitleMigration(memory)

    expect(updates).toEqual([])
  })
})
