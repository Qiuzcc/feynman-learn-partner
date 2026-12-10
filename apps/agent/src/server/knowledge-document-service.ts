import { firstHeadingTitle } from '../mastra/workflows/knowledge-doc-transcript'
import {
  ConversationNotFoundError,
  ConversationValidationError,
} from './conversation-service'
import {
  KnowledgeDocumentRepository,
  type KnowledgeDocumentDetail,
  type KnowledgeDocumentSummary,
  type ListKnowledgeDocumentsOptions,
} from './knowledge-document-repository'

const MAX_CONTENT_CHARACTERS = 200_000
const MAX_QUERY_CHARACTERS = 100

export class KnowledgeDocumentService {
  constructor(private readonly repository: KnowledgeDocumentRepository) {}

  async list(
    resourceId: string,
    options: ListKnowledgeDocumentsOptions,
  ): Promise<KnowledgeDocumentSummary[]> {
    if (options.tab !== 'recent' && options.tab !== 'favorites') {
      throw new ConversationValidationError('Invalid tab')
    }
    if (options.sort !== 'recent' && options.sort !== 'created') {
      throw new ConversationValidationError('Invalid sort')
    }
    const query = options.query.trim()
    if (Array.from(query).length > MAX_QUERY_CHARACTERS) {
      throw new ConversationValidationError(
        `Query must contain at most ${MAX_QUERY_CHARACTERS} characters`,
      )
    }
    return this.repository.list(resourceId, {
      tab: options.tab,
      query,
      sort: options.sort,
    })
  }

  async visit(
    resourceId: string,
    documentId: string,
  ): Promise<KnowledgeDocumentDetail> {
    return this.requireDocument(
      await this.repository.visit(resourceId, documentId),
    )
  }

  async update(
    resourceId: string,
    documentId: string,
    content: string,
  ): Promise<KnowledgeDocumentDetail> {
    const length = Array.from(content).length
    if (length < 1 || length > MAX_CONTENT_CHARACTERS) {
      throw new ConversationValidationError(
        `Content must contain 1-${MAX_CONTENT_CHARACTERS} characters`,
      )
    }
    const oldDocument = await this.requireDocument(
      await this.repository.get(resourceId, documentId),
    )
    return this.requireDocument(
      await this.repository.update(resourceId, documentId, {
        title: firstHeadingTitle(content) ?? oldDocument.title,
        content,
      }),
    )
  }

  async setFavorite(
    resourceId: string,
    documentId: string,
    favorite: boolean,
  ): Promise<KnowledgeDocumentDetail> {
    return this.requireDocument(
      await this.repository.setFavorite(resourceId, documentId, favorite),
    )
  }

  async delete(resourceId: string, documentId: string): Promise<void> {
    if (!(await this.repository.delete(resourceId, documentId))) {
      throw new ConversationNotFoundError()
    }
  }

  private requireDocument(document: KnowledgeDocumentDetail | null): KnowledgeDocumentDetail {
    if (!document) throw new ConversationNotFoundError()
    return document
  }
}
