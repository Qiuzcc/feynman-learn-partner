import { testScope } from '@/test/scope'
import { describe, expect, it, vi } from 'vitest'

import { ConversationApiError } from '@/lib/http/request'
import type { KnowledgeDocumentDetail } from '@/lib/http/rpc-types'
import { knowledgeApi } from './api'

const {
  deleteKnowledgeDocument,
  listKnowledgeDocuments,
  renameKnowledgeDocument,
  setKnowledgeDocumentFavorite,
  updateKnowledgeDocument,
  visitKnowledgeDocument,
} = knowledgeApi(testScope)

const DOCUMENT_ID = 'document/a'
const document: KnowledgeDocumentDetail = {
  id: DOCUMENT_ID,
  title: '知识文档',
  favorite: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lastAccessedAt: '2026-01-01T00:00:00.000Z',
  content: '# 知识文档',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fetchReturning(response: Response) {
  return vi.fn<typeof fetch>().mockResolvedValue(response)
}

function requestBody(fetchImpl: ReturnType<typeof fetchReturning>): unknown {
  return JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))
}

describe('knowledge document API client', () => {
  it('lists recent documents without a tab filter', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ documents: [document] }))

    await expect(
      listKnowledgeDocuments(
        { tab: 'recent', query: '', sort: 'recent' },
        fetchImpl,
      ),
    ).resolves.toEqual([document])
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/knowledge-docs?q=&sort=recent',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('GET')
  })

  it('encodes favorite, search, and sort query parameters', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ documents: [] }))

    await listKnowledgeDocuments(
      { tab: 'favorites', query: 'A&B / 中文', sort: 'created' },
      fetchImpl,
    )

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin +
        '/knowledge-docs?tab=favorites&q=A%26B+%2F+%E4%B8%AD%E6%96%87&sort=created',
    )
  })

  it('visits a document with POST', async () => {
    const visited = { ...document, lastAccessedAt: '2026-01-02T00:00:00.000Z' }
    const fetchImpl = fetchReturning(jsonResponse({ document: visited }))

    await expect(
      visitKnowledgeDocument(DOCUMENT_ID, fetchImpl),
    ).resolves.toEqual(visited)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/knowledge-docs/document%2Fa/visit',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBeUndefined()
    expect(
      new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).get(
        'X-Expected-User-Id',
      ),
    ).toBe('test')
  })

  it('重命名只提交标题，使用文档自身的地址', async () => {
    const updated = { ...document, title: '新名称' }
    const fetchImpl = fetchReturning(jsonResponse({ document: updated }))
    await expect(
      renameKnowledgeDocument(DOCUMENT_ID, '新名称', fetchImpl),
    ).resolves.toEqual(updated)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/knowledge-docs/document%2Fa',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PATCH')
    expect(requestBody(fetchImpl)).toEqual({ title: '新名称' })
  })

  it('updates content with PATCH', async () => {
    const updated = { ...document, content: '# 更新\n正文' }
    const fetchImpl = fetchReturning(jsonResponse({ document: updated }))

    await expect(
      updateKnowledgeDocument(DOCUMENT_ID, updated.content, fetchImpl),
    ).resolves.toEqual(updated)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/knowledge-docs/document%2Fa',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PATCH')
    expect(requestBody(fetchImpl)).toEqual({
      content: updated.content,
    })
  })

  it.each([true, false])('sets favorite to %s', async favorite => {
    const updated = { ...document, favorite }
    const fetchImpl = fetchReturning(jsonResponse({ document: updated }))

    await expect(
      setKnowledgeDocumentFavorite(DOCUMENT_ID, favorite, fetchImpl),
    ).resolves.toEqual(updated)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/knowledge-docs/document%2Fa/favorite',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PATCH')
    expect(requestBody(fetchImpl)).toEqual({
      favorite,
    })
  })

  it('deletes a document and accepts 204', async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }))

    await expect(
      deleteKnowledgeDocument(DOCUMENT_ID, fetchImpl),
    ).resolves.toBeUndefined()
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/knowledge-docs/document%2Fa',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('DELETE')
  })

  it('surfaces server errors as ConversationApiError', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ error: 'Document not found' }, 404),
    )

    const result = listKnowledgeDocuments(
      { tab: 'recent', query: '', sort: 'recent' },
      fetchImpl,
    )
    await expect(result).rejects.toBeInstanceOf(ConversationApiError)
    await expect(result).rejects.toMatchObject({
      message: 'Document not found',
      status: 404,
    })
  })
})
