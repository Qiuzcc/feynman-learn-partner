import type {
  ImportMarkdownInput,
  KnowledgeDocumentDetail,
  KnowledgeDocumentListOptions,
  KnowledgeDocumentSummary,
} from '@feynman-learn-partner/contracts'

import { request } from '@/lib/http/request'
import type { Scope } from '@/lib/workspace'
import { workspaceFetch } from '@/lib/http/workspace-fetch'

function documentPath(documentId: string): string {
  return `/knowledge-docs/${encodeURIComponent(documentId)}`
}

export function knowledgeApi(scope: Scope) {
  async function detail(
    path: string,
    init: RequestInit,
    fetchImpl?: typeof fetch,
  ) {
    const result = await request<{ document: KnowledgeDocumentDetail }>(
      path,
      init,
      workspaceFetch(scope, fetchImpl),
      scope.origin,
    )
    return result.document
  }

  return {
    importMarkdown(input: ImportMarkdownInput, fetchImpl?: typeof fetch) {
      return detail(
        '/knowledge-docs/import',
        { method: 'POST', body: JSON.stringify(input) },
        fetchImpl,
      )
    },
    async listKnowledgeDocuments(
      options: KnowledgeDocumentListOptions,
      fetchImpl?: typeof fetch,
    ) {
      const params = new URLSearchParams()
      if (options.tab !== 'recent') params.set('tab', options.tab)
      params.set('q', options.query)
      params.set('sort', options.sort)
      const result = await request<{ documents: KnowledgeDocumentSummary[] }>(
        `/knowledge-docs?${params}`,
        { method: 'GET' },
        workspaceFetch(scope, fetchImpl),
        scope.origin,
      )
      return result.documents
    },
    visitKnowledgeDocument(documentId: string, fetchImpl?: typeof fetch) {
      return detail(
        `${documentPath(documentId)}/visit`,
        { method: 'POST' },
        fetchImpl,
      )
    },
    updateKnowledgeDocument(
      documentId: string,
      content: string,
      fetchImpl?: typeof fetch,
    ) {
      return detail(
        documentPath(documentId),
        {
          method: 'PATCH',
          body: JSON.stringify({ content }),
        },
        fetchImpl,
      )
    },
    setKnowledgeDocumentFavorite(
      documentId: string,
      favorite: boolean,
      fetchImpl?: typeof fetch,
    ) {
      return detail(
        `${documentPath(documentId)}/favorite`,
        {
          method: 'PATCH',
          body: JSON.stringify({ favorite }),
        },
        fetchImpl,
      )
    },
    deleteKnowledgeDocument(documentId: string, fetchImpl?: typeof fetch) {
      return request<void>(
        documentPath(documentId),
        { method: 'DELETE' },
        workspaceFetch(scope, fetchImpl),
        scope.origin,
      )
    },
  }
}
