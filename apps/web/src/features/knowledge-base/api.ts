import { request } from '@/lib/request'

export type KnowledgeDocumentSummary = {
  id: string
  title: string
  favorite: boolean
  createdAt: string
  updatedAt: string
  lastAccessedAt: string
}

export type KnowledgeDocumentDetail = KnowledgeDocumentSummary & {
  content: string
}

export type KnowledgeDocumentListOptions = {
  tab: 'recent' | 'favorites'
  query: string
  sort: 'recent' | 'created'
}

function documentPath(documentId: string): string {
  return `/knowledge-docs/${encodeURIComponent(documentId)}`
}

export async function listKnowledgeDocuments(
  resourceId: string,
  options: KnowledgeDocumentListOptions,
  fetchImpl?: typeof fetch,
): Promise<KnowledgeDocumentSummary[]> {
  const params = new URLSearchParams({ resourceId })
  if (options.tab !== 'recent') params.set('tab', options.tab)
  params.set('q', options.query)
  params.set('sort', options.sort)

  const result = await request<{ documents: KnowledgeDocumentSummary[] }>(
    `/knowledge-docs?${params}`,
    { method: 'GET' },
    fetchImpl,
  )
  return result.documents
}

export async function visitKnowledgeDocument(
  resourceId: string,
  documentId: string,
  fetchImpl?: typeof fetch,
): Promise<KnowledgeDocumentDetail> {
  const result = await request<{ document: KnowledgeDocumentDetail }>(
    `${documentPath(documentId)}/visit`,
    { method: 'POST', body: JSON.stringify({ resourceId }) },
    fetchImpl,
  )
  return result.document
}

export async function updateKnowledgeDocument(
  resourceId: string,
  documentId: string,
  content: string,
  fetchImpl?: typeof fetch,
): Promise<KnowledgeDocumentDetail> {
  const result = await request<{ document: KnowledgeDocumentDetail }>(
    documentPath(documentId),
    {
      method: 'PATCH',
      body: JSON.stringify({ resourceId, content }),
    },
    fetchImpl,
  )
  return result.document
}

export async function setKnowledgeDocumentFavorite(
  resourceId: string,
  documentId: string,
  favorite: boolean,
  fetchImpl?: typeof fetch,
): Promise<KnowledgeDocumentDetail> {
  const result = await request<{ document: KnowledgeDocumentDetail }>(
    `${documentPath(documentId)}/favorite`,
    {
      method: 'PATCH',
      body: JSON.stringify({ resourceId, favorite }),
    },
    fetchImpl,
  )
  return result.document
}

export async function deleteKnowledgeDocument(
  resourceId: string,
  documentId: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  await request<void>(
    `${documentPath(documentId)}?${new URLSearchParams({ resourceId })}`,
    { method: 'DELETE' },
    fetchImpl,
  )
}
