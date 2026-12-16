import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ConversationNotFoundError,
  ConversationValidationError,
} from './conversation-service'
import type { KnowledgeDocumentListOptions } from '@feynman-learn-partner/contracts'
import { KnowledgeDocumentRepository } from './knowledge-document-repository'
import { KnowledgeDocumentService } from './knowledge-document-service'

const RESOURCE_ID = 'resource-a'
const OTHER_RESOURCE_ID = 'resource-b'

let directory: string
let repository: KnowledgeDocumentRepository
let service: KnowledgeDocumentService

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'knowledge-document-service-'))
  repository = new KnowledgeDocumentRepository(
    `file:${join(directory, 'knowledge.db')}`,
  )
  service = new KnowledgeDocumentService(repository)
})

afterEach(() => {
  vi.restoreAllMocks()
  repository.close()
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

describe('KnowledgeDocumentService', () => {
  it('trims search input and passes list options to the repository', async () => {
    const { documentId } = await save('run-1', 'Needle title', 'body')
    const list = vi.spyOn(repository, 'list')

    const documents = await service.list(RESOURCE_ID, {
      tab: 'recent',
      query: '  needle  ',
      sort: 'created',
    })

    expect(list).toHaveBeenCalledWith(RESOURCE_ID, {
      tab: 'recent',
      query: 'needle',
      sort: 'created',
    } satisfies KnowledgeDocumentListOptions)
    expect(documents.map(document => document.id)).toEqual([documentId])
  })

  it.each([
    ['tab', 'all'],
    ['sort', 'updated'],
    ['query', 'x'.repeat(101)],
  ] as const)('rejects an invalid list %s', async (key, value) => {
    await expect(
      service.list(RESOURCE_ID, {
        tab: 'recent',
        query: '',
        sort: 'recent',
        [key]: value,
      }),
    ).rejects.toBeInstanceOf(ConversationValidationError)
  })

  it('accepts a 100-character search and returns favorites in the selected tab', async () => {
    const { documentId } = await save('run-1', 'First', 'x'.repeat(100))
    await save('run-2', 'Second', 'other')
    await service.setFavorite(RESOURCE_ID, documentId, true)

    await expect(
      service.list(RESOURCE_ID, {
        tab: 'recent',
        query: 'x'.repeat(100),
        sort: 'recent',
      }),
    ).resolves.toMatchObject([{ id: documentId }])
    await expect(
      service.list(RESOURCE_ID, {
        tab: 'favorites',
        query: '',
        sort: 'recent',
      }),
    ).resolves.toMatchObject([{ id: documentId, favorite: true }])
  })

  it('returns a visited document and records its access time', async () => {
    const { documentId, savedAt } = await save('run-1', 'Title', 'Body')
    await new Promise(resolve => setTimeout(resolve, 5))

    const document = await service.visit(RESOURCE_ID, documentId)

    expect(document).toMatchObject({ id: documentId, content: 'Body' })
    expect(document.lastAccessedAt > savedAt).toBe(true)
  })

  it('maps missing and foreign visits to not found without exposing content', async () => {
    const { documentId, savedAt } = await save('run-1', 'Private', 'secret')
    await new Promise(resolve => setTimeout(resolve, 5))

    await expect(
      service.visit(OTHER_RESOURCE_ID, documentId),
    ).rejects.toBeInstanceOf(ConversationNotFoundError)
    await expect(service.visit(RESOURCE_ID, 'missing')).rejects.toBeInstanceOf(
      ConversationNotFoundError,
    )
    expect(await repository.get(RESOURCE_ID, documentId)).toMatchObject({
      lastAccessedAt: savedAt,
    })
  })

  it.each(['', 'x'.repeat(200_001)])(
    'rejects invalid content length %#',
    async content => {
      const { documentId } = await save('run-1', 'Original', 'original')

      await expect(
        service.update(RESOURCE_ID, documentId, content),
      ).rejects.toBeInstanceOf(ConversationValidationError)
      expect((await repository.get(RESOURCE_ID, documentId))?.content).toBe(
        'original',
      )
    },
  )

  it('counts Unicode code points rather than UTF-16 code units at the content limit', async () => {
    const { documentId } = await save('run-1', 'Original', 'original')
    const content = '😀'.repeat(200_000)

    await expect(
      service.update(RESOURCE_ID, documentId, content),
    ).resolves.toMatchObject({
      content,
    })
  })

  it('updates the title from the first H1', async () => {
    const { documentId } = await save('run-1', 'Old title', 'old')

    await expect(
      service.update(RESOURCE_ID, documentId, '## Section\n# New title\nbody'),
    ).resolves.toMatchObject({
      title: 'New title',
      content: '## Section\n# New title\nbody',
    })
  })

  it('preserves the old title when the new content has no H1', async () => {
    const { documentId } = await save('run-1', 'Old title', 'old')

    await expect(
      service.update(RESOURCE_ID, documentId, '## Section\nbody'),
    ).resolves.toMatchObject({
      title: 'Old title',
      content: '## Section\nbody',
    })
  })

  it('maps missing and foreign updates to not found', async () => {
    const { documentId } = await save('run-1', 'Original', 'original')

    await expect(
      service.update(OTHER_RESOURCE_ID, documentId, '# Changed'),
    ).rejects.toBeInstanceOf(ConversationNotFoundError)
    await expect(
      service.update(RESOURCE_ID, 'missing', '# Changed'),
    ).rejects.toBeInstanceOf(ConversationNotFoundError)
    expect((await repository.get(RESOURCE_ID, documentId))?.content).toBe(
      'original',
    )
  })

  it('sets both favorite states and maps missing or foreign documents to not found', async () => {
    const { documentId } = await save('run-1', 'Title', 'body')

    await expect(
      service.setFavorite(RESOURCE_ID, documentId, true),
    ).resolves.toMatchObject({
      favorite: true,
    })
    await expect(
      service.setFavorite(RESOURCE_ID, documentId, false),
    ).resolves.toMatchObject({
      favorite: false,
    })
    await expect(
      service.setFavorite(OTHER_RESOURCE_ID, documentId, true),
    ).rejects.toBeInstanceOf(ConversationNotFoundError)
    await expect(
      service.setFavorite(RESOURCE_ID, 'missing', true),
    ).rejects.toBeInstanceOf(ConversationNotFoundError)
  })

  it('deletes owned documents and maps repeated or foreign deletes to not found', async () => {
    const { documentId } = await save('run-1', 'Title', 'body')

    await expect(
      service.delete(RESOURCE_ID, documentId),
    ).resolves.toBeUndefined()
    await expect(
      service.delete(RESOURCE_ID, documentId),
    ).rejects.toBeInstanceOf(ConversationNotFoundError)

    const foreignId = (await save('run-2', 'Other', 'other')).documentId
    await expect(
      service.delete(OTHER_RESOURCE_ID, foreignId),
    ).rejects.toBeInstanceOf(ConversationNotFoundError)
    expect(await repository.get(RESOURCE_ID, foreignId)).not.toBeNull()
  })
})
