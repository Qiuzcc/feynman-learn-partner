import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type {
  KnowledgeDocumentDetail,
  KnowledgeDocumentSummary,
} from '@feynman-learn-partner/contracts'
import { KnowledgeDocumentRepository } from './knowledge-document-repository'
import { createKnowledgeDocumentRoutes } from './knowledge-document-routes'

const RESOURCE_ID = 'resource-a'
const OTHER_RESOURCE_ID = 'resource-b'

let directory: string
let repository: KnowledgeDocumentRepository
let app: Hono

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'knowledge-document-routes-'))
  repository = new KnowledgeDocumentRepository(
    `file:${join(directory, 'knowledge.db')}`,
  )
  app = new Hono()
  for (const route of createKnowledgeDocumentRoutes(repository)) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
})

afterEach(() => {
  repository.close()
  rmSync(directory, { recursive: true, force: true })
})

async function save(runId: string, title: string, content: string) {
  return repository.saveGeneratedDocument({
    runId,
    resourceId: RESOURCE_ID,
    threadId: `thread-${runId}`,
    title,
    content,
  })
}

function patch(path: string, body: unknown) {
  return app.request(path, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('knowledge document routes', () => {
  it('lists documents with defaults and explicit tab, query and sort', async () => {
    const { documentId } = await save('run-1', 'Needle title', 'body')
    await save('run-2', 'Other', 'body')

    const defaults = await app.request(
      `/knowledge-docs?resourceId=${RESOURCE_ID}`,
    )
    expect(defaults.status).toBe(200)
    expect(await defaults.json()).toEqual({
      documents: expect.arrayContaining([
        expect.objectContaining({ id: documentId, title: 'Needle title' }),
      ]),
    })

    const filtered = await app.request(
      `/knowledge-docs?resourceId=${RESOURCE_ID}&tab=favorites&q=${encodeURIComponent('  needle  ')}&sort=created`,
    )
    expect(filtered.status).toBe(200)
    expect(await filtered.json()).toEqual({ documents: [] })

    await repository.setFavorite(RESOURCE_ID, documentId, true)
    const favorites = await app.request(
      `/knowledge-docs?resourceId=${RESOURCE_ID}&tab=favorites&q=needle&sort=created`,
    )
    const { documents } = (await favorites.json()) as {
      documents: KnowledgeDocumentSummary[]
    }
    expect(documents).toHaveLength(1)
    expect(documents[0]).toMatchObject({ id: documentId, favorite: true })
    expect(documents[0]).not.toHaveProperty('content')
  })

  it('accepts a 100-code-point search query', async () => {
    const { documentId } = await save('run-1', 'Emoji', '😀'.repeat(100))

    const response = await app.request(
      `/knowledge-docs?resourceId=${RESOURCE_ID}&q=${encodeURIComponent('😀'.repeat(100))}`,
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      documents: [expect.objectContaining({ id: documentId })],
    })
  })

  it.each([
    `/knowledge-docs?resourceId=${RESOURCE_ID}&tab=all`,
    `/knowledge-docs?resourceId=${RESOURCE_ID}&sort=updated`,
    `/knowledge-docs?resourceId=${RESOURCE_ID}&q=${'x'.repeat(101)}`,
    `/knowledge-docs?resourceId=${RESOURCE_ID}&q=${encodeURIComponent('😀'.repeat(101))}`,
    `/knowledge-docs?resourceId=${RESOURCE_ID}&tab=`,
    `/knowledge-docs?resourceId=${RESOURCE_ID}&sort=`,
    '/knowledge-docs?resourceId=',
  ])('rejects invalid list query %s', async path => {
    const response = await app.request(path)
    expect(response.status).toBe(400)
  })

  it('visits a document, returns its body and updates access time', async () => {
    const { documentId, savedAt } = await save('run-1', 'Title', 'Body')
    await new Promise(resolve => setTimeout(resolve, 5))

    const response = await app.request(`/knowledge-docs/${documentId}/visit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID }),
    })

    expect(response.status).toBe(200)
    const { document } = (await response.json()) as {
      document: KnowledgeDocumentDetail
    }
    expect(document).toMatchObject({ id: documentId, content: 'Body' })
    expect(document.lastAccessedAt > savedAt).toBe(true)
  })

  it.each([
    ['/knowledge-docs/missing/visit', RESOURCE_ID],
    ['/knowledge-docs/run-1/visit', OTHER_RESOURCE_ID],
  ])('maps unavailable visits %s to 404', async (path, resourceId) => {
    await save('run-1', 'Title', 'Body')

    const response = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId }),
    })

    expect(response.status).toBe(404)
  })

  it('updates content and its H1 title', async () => {
    const { documentId } = await save('run-1', 'Old title', 'old')

    const response = await patch(`/knowledge-docs/${documentId}`, {
      resourceId: RESOURCE_ID,
      content: '# New title\nbody',
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      document: expect.objectContaining({
        id: documentId,
        title: 'New title',
        content: '# New title\nbody',
      }),
    })
  })

  it('preserves the title when edited content has no H1', async () => {
    const { documentId } = await save('run-1', 'Old title', 'old')

    const response = await patch(`/knowledge-docs/${documentId}`, {
      resourceId: RESOURCE_ID,
      content: 'body only',
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      document: expect.objectContaining({
        title: 'Old title',
        content: 'body only',
      }),
    })
  })

  it.each(['', 'x'.repeat(200_001)])(
    'rejects invalid update content %#',
    async content => {
      const { documentId } = await save('run-1', 'Old title', 'old')

      const response = await patch(`/knowledge-docs/${documentId}`, {
        resourceId: RESOURCE_ID,
        content,
      })

      expect(response.status).toBe(400)
      expect(await repository.get(RESOURCE_ID, documentId)).toMatchObject({
        content: 'old',
      })
    },
  )

  it('maps missing and foreign updates to 404', async () => {
    const { documentId } = await save('run-1', 'Title', 'Body')

    expect(
      (
        await patch(`/knowledge-docs/${documentId}`, {
          resourceId: OTHER_RESOURCE_ID,
          content: 'changed',
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await patch('/knowledge-docs/missing', {
          resourceId: RESOURCE_ID,
          content: 'changed',
        })
      ).status,
    ).toBe(404)
    expect(await repository.get(RESOURCE_ID, documentId)).toMatchObject({
      content: 'Body',
    })
  })

  it('sets and clears a favorite', async () => {
    const { documentId } = await save('run-1', 'Title', 'Body')

    for (const favorite of [true, false]) {
      const response = await patch(`/knowledge-docs/${documentId}/favorite`, {
        resourceId: RESOURCE_ID,
        favorite,
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        document: expect.objectContaining({ id: documentId, favorite }),
      })
    }
  })

  it('validates favorite bodies and document ownership', async () => {
    const { documentId } = await save('run-1', 'Title', 'Body')

    for (const body of [
      { resourceId: RESOURCE_ID, favorite: 'yes' },
      { resourceId: RESOURCE_ID },
      { resourceId: '', favorite: true },
    ]) {
      expect(
        (await patch(`/knowledge-docs/${documentId}/favorite`, body)).status,
      ).toBe(400)
    }
    expect(
      (
        await patch(`/knowledge-docs/${documentId}/favorite`, {
          resourceId: OTHER_RESOURCE_ID,
          favorite: true,
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await patch('/knowledge-docs/missing/favorite', {
          resourceId: RESOURCE_ID,
          favorite: true,
        })
      ).status,
    ).toBe(404)
  })

  it('deletes a document with 204 and maps repeated or foreign deletes to 404', async () => {
    const { documentId } = await save('run-1', 'Title', 'Body')

    const deleted = await app.request(
      `/knowledge-docs/${documentId}?resourceId=${RESOURCE_ID}`,
      { method: 'DELETE' },
    )
    expect(deleted.status).toBe(204)
    expect(await deleted.text()).toBe('')
    expect(
      (
        await app.request(
          `/knowledge-docs/${documentId}?resourceId=${RESOURCE_ID}`,
          {
            method: 'DELETE',
          },
        )
      ).status,
    ).toBe(404)

    const foreignId = (await save('run-2', 'Other', 'body')).documentId
    expect(
      (
        await app.request(
          `/knowledge-docs/${foreignId}?resourceId=${OTHER_RESOURCE_ID}`,
          {
            method: 'DELETE',
          },
        )
      ).status,
    ).toBe(404)
    expect(await repository.get(RESOURCE_ID, foreignId)).not.toBeNull()
  })

  it.each([
    ['PATCH', '/knowledge-docs/run-1'],
    ['PATCH', '/knowledge-docs/run-1/favorite'],
    ['POST', '/knowledge-docs/run-1/visit'],
  ])('rejects malformed JSON for %s %s', async (method, path) => {
    await save('run-1', 'Title', 'Body')

    const response = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: '{oops',
    })

    expect(response.status).toBe(400)
  })
})
