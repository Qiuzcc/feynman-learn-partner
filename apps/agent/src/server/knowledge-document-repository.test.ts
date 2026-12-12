import { createClient, type Client } from '@libsql/client'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { KnowledgeDocumentRepository } from './knowledge-document-repository'

const RESOURCE_ID = 'resource-a'
const OTHER_RESOURCE_ID = 'resource-b'

let directory: string
let client: Client
let repository: KnowledgeDocumentRepository

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'knowledge-documents-'))
  const url = `file:${join(directory, 'knowledge.db')}`
  repository = new KnowledgeDocumentRepository(url)
  client = createClient({ url })
})

afterEach(() => {
  repository.close()
  client.close()
  rmSync(directory, { recursive: true, force: true })
})

async function save(
  runId: string,
  title: string,
  content: string,
  resourceId = RESOURCE_ID,
) {
  return repository.saveGeneratedDocument({
    runId,
    resourceId,
    threadId: `thread-${runId}`,
    title,
    content,
  })
}

describe('KnowledgeDocumentRepository', () => {
  it('initializes the table and indexes idempotently', async () => {
    await repository.init()
    await repository.init()

    const result = await client.execute(`
      SELECT type, name FROM sqlite_master
      WHERE tbl_name = 'knowledge_documents' AND type IN ('table', 'index')
      ORDER BY type, name
    `)
    expect(
      result.rows
        .map(row => row.name)
        .filter(name => !String(name).startsWith('sqlite_autoindex')),
    ).toEqual([
      'idx_knowledge_documents_accessed',
      'idx_knowledge_documents_created',
      'idx_knowledge_documents_favorite_accessed',
      'knowledge_documents',
    ])
  })

  it('stores all generated fields and does not overwrite an existing run', async () => {
    const first = await save(
      'run-1',
      'First title',
      '# Original\n\n100% literal',
    )
    const second = await save(
      'run-1',
      'Replacement title',
      'Replacement content',
    )
    const document = await repository.get(RESOURCE_ID, first.documentId)

    expect(first.documentId).toBe('run-1')
    expect(first.savedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(second).toEqual(first)
    expect(document).toEqual({
      id: 'run-1',
      title: 'First title',
      favorite: false,
      createdAt: first.savedAt,
      updatedAt: first.savedAt,
      lastAccessedAt: first.savedAt,
      content: '# Original\n\n100% literal',
    })
    const rows = await client.execute('SELECT * FROM knowledge_documents')
    expect(rows.rows).toHaveLength(1)
    expect(rows.rows[0]).toMatchObject({
      id: 'run-1',
      resource_id: RESOURCE_ID,
      thread_id: 'thread-run-1',
      run_id: 'run-1',
      title: 'First title',
      content: '# Original\n\n100% literal',
      favorite: 0,
    })
  })

  it('returns the original creation timestamp when retrying a save after an edit', async () => {
    const first = await save('run-1', 'First title', 'Original content')
    await new Promise(resolve => setTimeout(resolve, 5))
    const edited = await repository.update(RESOURCE_ID, first.documentId, {
      title: 'Edited title',
      content: 'Edited content',
    })
    expect(edited!.updatedAt > first.savedAt).toBe(true)

    const retry = await save(
      'run-1',
      'Replacement title',
      'Replacement content',
    )

    expect(retry).toEqual(first)
    expect(await repository.get(RESOURCE_ID, first.documentId)).toMatchObject({
      createdAt: first.savedAt,
      updatedAt: edited!.updatedAt,
      title: 'Edited title',
      content: 'Edited content',
    })
  })

  it.each([
    ['empty', '', false],
    ['one code point', '😀', true],
    ['200,000 code points', '😀'.repeat(200_000), true],
    ['200,001 code points', '😀'.repeat(200_001), false],
  ] as const)(
    'validates generated content at the persistence boundary: %s',
    async (_name, content, valid) => {
      if (valid) {
        const { documentId } = await save('run-boundary', 'Title', content)
        expect((await repository.get(RESOURCE_ID, documentId))?.content).toBe(
          content,
        )
      } else {
        await expect(save('run-boundary', 'Title', content)).rejects.toThrow(
          'Content must contain 1-200000 characters',
        )
        await repository.init()
        expect(
          await client.execute('SELECT * FROM knowledge_documents'),
        ).toMatchObject({ rows: [] })
      }
    },
  )

  it.each([
    ['empty', '', false],
    ['one code point', '😀', true],
    ['200,000 code points', '😀'.repeat(200_000), true],
    ['200,001 code points', '😀'.repeat(200_001), false],
  ] as const)(
    'applies the same content boundary to updates: %s',
    async (_name, content, valid) => {
      const { documentId } = await save('run-update', 'Title', 'original')
      if (valid) {
        await expect(
          repository.update(RESOURCE_ID, documentId, {
            title: 'Title',
            content,
          }),
        ).resolves.toMatchObject({ content })
      } else {
        await expect(
          repository.update(RESOURCE_ID, documentId, {
            title: 'Title',
            content,
          }),
        ).rejects.toThrow('Content must contain 1-200000 characters')
        expect(await repository.get(RESOURCE_ID, documentId)).toMatchObject({
          content: 'original',
        })
      }
    },
  )

  it('lists mixed favorite/non-favorite documents in recent order for both tabs and sorts', async () => {
    const favoriteOld = await save('favorite-old', 'Favorite old', 'body')
    await new Promise(resolve => setTimeout(resolve, 5))
    const plain = await save('plain', 'Plain', 'body')
    await new Promise(resolve => setTimeout(resolve, 5))
    const favoriteNew = await save('favorite-new', 'Favorite new', 'body')
    await repository.setFavorite(RESOURCE_ID, favoriteOld.documentId, true)
    await repository.setFavorite(RESOURCE_ID, favoriteNew.documentId, true)
    await new Promise(resolve => setTimeout(resolve, 5))
    await repository.visit(RESOURCE_ID, plain.documentId)

    for (const [tab, recent, created] of [
      [
        'recent',
        [plain.documentId, favoriteNew.documentId, favoriteOld.documentId],
        [favoriteNew.documentId, plain.documentId, favoriteOld.documentId],
      ],
      [
        'favorites',
        [favoriteNew.documentId, favoriteOld.documentId],
        [favoriteNew.documentId, favoriteOld.documentId],
      ],
    ] as const) {
      for (const [sort, expected] of [
        ['recent', recent],
        ['created', created],
      ] as const) {
        const documents = await repository.list(RESOURCE_ID, {
          tab,
          sort,
          query: '',
        })
        expect(documents.map(document => document.id)).toEqual(expected)
        expect(documents.map(document => document.favorite)).toEqual(
          expected.map(id => id !== plain.documentId),
        )
      }
    }
  })

  it('lists all recent documents sorted by access then creation', async () => {
    const older = await save('run-old', 'Older', 'older')
    await new Promise(resolve => setTimeout(resolve, 5))
    const newer = await save('run-new', 'Newer', 'newer')

    const documents = await repository.list(RESOURCE_ID, {
      tab: 'recent',
      query: '',
      sort: 'recent',
    })
    expect(documents.map(document => document.id)).toEqual([
      newer.documentId,
      older.documentId,
    ])
    expect(documents[0]).not.toHaveProperty('content')
    expect(
      await repository.list(OTHER_RESOURCE_ID, {
        tab: 'recent',
        query: '',
        sort: 'recent',
      }),
    ).toEqual([])
  })

  it('sorts recent documents by creation time when requested', async () => {
    const older = await save('run-old', 'Older', 'older')
    await new Promise(resolve => setTimeout(resolve, 5))
    const newer = await save('run-new', 'Newer', 'newer')
    await repository.visit(RESOURCE_ID, older.documentId)

    expect(
      (
        await repository.list(RESOURCE_ID, {
          tab: 'recent',
          query: '',
          sort: 'created',
        })
      ).map(document => document.id),
    ).toEqual([newer.documentId, older.documentId])
  })

  it('filters favorites before sorting', async () => {
    const first = await save('run-1', 'First', 'first')
    const second = await save('run-2', 'Second', 'second')
    await save('run-3', 'Third', 'third')
    await repository.setFavorite(RESOURCE_ID, first.documentId, true)
    await repository.setFavorite(RESOURCE_ID, second.documentId, true)

    const favorites = await repository.list(RESOURCE_ID, {
      tab: 'favorites',
      query: '',
      sort: 'recent',
    })
    expect(favorites.map(document => document.id)).toEqual([
      second.documentId,
      first.documentId,
    ])
    expect(favorites.every(document => document.favorite)).toBe(true)
  })

  it.each([
    ['100%', ['run-percent']],
    ['under_score', ['run-underscore']],
    ["owner's", ['run-quote']],
    ['Needle', ['run-content', 'run-title']],
  ])(
    'searches titles and content literally for %s',
    async (query, expected) => {
      await save('run-percent', 'Percent', 'A 100% match')
      await save('run-underscore', 'Misc', 'under_score')
      await save('run-quote', "Owner's doc", 'quotes')
      await save('run-title', 'Needle title', 'body')
      await save('run-content', 'Body title', 'needle in body')
      await save('run-other', 'Other', 'nothing relevant')

      const documents = await repository.list(RESOURCE_ID, {
        tab: 'recent',
        query,
        sort: 'created',
      })
      expect(documents.map(document => document.id).sort()).toEqual(expected)
    },
  )

  it('returns null or false for another resource on every single-document operation', async () => {
    const { documentId } = await save('run-1', 'Title', 'Content')
    const other = OTHER_RESOURCE_ID

    await expect(repository.get(other, documentId)).resolves.toBeNull()
    await expect(repository.visit(other, documentId)).resolves.toBeNull()
    await expect(
      repository.update(other, documentId, {
        title: 'Changed',
        content: 'Changed',
      }),
    ).resolves.toBeNull()
    await expect(
      repository.setFavorite(other, documentId, true),
    ).resolves.toBeNull()
    await expect(repository.delete(other, documentId)).resolves.toBe(false)
    await expect(repository.get(RESOURCE_ID, 'missing')).resolves.toBeNull()
  })

  it('visits, updates, favorites and deletes the owned document', async () => {
    const { documentId, savedAt } = await save('run-1', 'Title', 'Content')
    await repository.setFavorite(RESOURCE_ID, documentId, true)
    expect((await repository.get(RESOURCE_ID, documentId))?.favorite).toBe(true)

    await new Promise(resolve => setTimeout(resolve, 5))
    const visited = await repository.visit(RESOURCE_ID, documentId)
    expect(visited!.lastAccessedAt > savedAt).toBe(true)
    expect(visited?.updatedAt).toBe(savedAt)

    await new Promise(resolve => setTimeout(resolve, 5))
    const updated = await repository.update(RESOURCE_ID, documentId, {
      title: 'Updated title',
      content: 'Updated content',
    })
    expect(updated).toMatchObject({
      id: documentId,
      title: 'Updated title',
      content: 'Updated content',
      favorite: true,
      lastAccessedAt: visited?.lastAccessedAt,
    })
    expect(updated!.updatedAt > visited!.updatedAt).toBe(true)
    expect((await repository.get(RESOURCE_ID, documentId))?.content).toBe(
      'Updated content',
    )

    await expect(repository.delete(RESOURCE_ID, documentId)).resolves.toBe(true)
    await expect(repository.get(RESOURCE_ID, documentId)).resolves.toBeNull()
    await expect(repository.delete(RESOURCE_ID, documentId)).resolves.toBe(
      false,
    )
  })
})
