export type ImportMarkdownInput = {
  fileName: string
  content: string
}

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
