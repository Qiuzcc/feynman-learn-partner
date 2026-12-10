import { createClient, type Client, type Row } from '@libsql/client'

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

export type ListKnowledgeDocumentsOptions = {
  tab: 'recent' | 'favorites'
  query: string
  sort: 'recent' | 'created'
}

type DocumentRow = Row & {
  id: string
  resource_id: string
  thread_id: string
  run_id: string
  title: string
  content: string
  favorite: number
  created_at: string
  updated_at: string
  last_accessed_at: string
}

export function validateKnowledgeDocumentContent(content: string): void {
  const length = Array.from(content).length
  if (length < 1 || length > 200_000) {
    throw new Error('Content must contain 1-200000 characters')
  }
}

function toSummary(row: DocumentRow): KnowledgeDocumentSummary {
  return {
    id: row.id,
    title: row.title,
    favorite: Number(row.favorite) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastAccessedAt: row.last_accessed_at,
  }
}

function toDetail(row: DocumentRow): KnowledgeDocumentDetail {
  return { ...toSummary(row), content: row.content }
}

export class KnowledgeDocumentRepository {
  private readonly client: Client
  private initPromise: Promise<void> | undefined

  constructor(url: string) {
    this.client = createClient({ url })
  }

  init(): Promise<void> {
    this.initPromise ??= this.initialize().catch(error => {
      this.initPromise = undefined
      throw error
    })
    return this.initPromise
  }

  private async initialize(): Promise<void> {
    await this.client.executeMultiple(`
      CREATE TABLE IF NOT EXISTS knowledge_documents (
        id TEXT PRIMARY KEY,
        resource_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        run_id TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        favorite INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_accessed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_knowledge_documents_accessed
        ON knowledge_documents (resource_id, last_accessed_at DESC);
      CREATE INDEX IF NOT EXISTS idx_knowledge_documents_favorite_accessed
        ON knowledge_documents (resource_id, favorite, last_accessed_at DESC);
      CREATE INDEX IF NOT EXISTS idx_knowledge_documents_created
        ON knowledge_documents (resource_id, created_at DESC);
    `)
  }

  async saveGeneratedDocument(input: {
    runId: string
    resourceId: string
    threadId: string
    title: string
    content: string
  }): Promise<{ documentId: string; savedAt: string }> {
    validateKnowledgeDocumentContent(input.content)
    await this.init()
    const now = new Date().toISOString()
    await this.client.execute({
      sql: `INSERT INTO knowledge_documents
        (id, resource_id, thread_id, run_id, title, content, favorite,
         created_at, updated_at, last_accessed_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
        ON CONFLICT(run_id) DO NOTHING`,
      args: [
        input.runId,
        input.resourceId,
        input.threadId,
        input.runId,
        input.title,
        input.content,
        now,
        now,
        now,
      ],
    })
    const result = await this.client.execute({
      sql: 'SELECT created_at FROM knowledge_documents WHERE run_id = ? AND resource_id = ?',
      args: [input.runId, input.resourceId],
    })
    const savedAt = result.rows[0]?.created_at
    if (!savedAt) throw new Error('Generated document was not found after save')
    return { documentId: input.runId, savedAt: String(savedAt) }
  }

  async list(
    resourceId: string,
    options: ListKnowledgeDocumentsOptions,
  ): Promise<KnowledgeDocumentSummary[]> {
    await this.init()
    const favoriteFilter = options.tab === 'favorites' ? 'AND favorite = 1' : ''
    const orderBy =
      options.sort === 'created'
        ? 'created_at DESC, id DESC'
        : 'last_accessed_at DESC, created_at DESC, id DESC'
    const searchFilter = options.query
      ? 'AND (instr(lower(title), lower(?)) > 0 OR instr(lower(content), lower(?)) > 0)'
      : ''
    const args: string[] = [resourceId]
    if (options.query) args.push(options.query, options.query)
    const result = await this.client.execute({
      sql: `SELECT id, title, favorite, created_at, updated_at, last_accessed_at
        FROM knowledge_documents
        WHERE resource_id = ? ${favoriteFilter} ${searchFilter}
        ORDER BY ${orderBy}`,
      args,
    })
    return result.rows.map(row => toSummary(row as DocumentRow))
  }

  async get(
    resourceId: string,
    documentId: string,
  ): Promise<KnowledgeDocumentDetail | null> {
    await this.init()
    const result = await this.client.execute({
      sql: 'SELECT * FROM knowledge_documents WHERE id = ? AND resource_id = ?',
      args: [documentId, resourceId],
    })
    return result.rows[0] ? toDetail(result.rows[0] as DocumentRow) : null
  }

  async visit(
    resourceId: string,
    documentId: string,
  ): Promise<KnowledgeDocumentDetail | null> {
    await this.init()
    await this.client.execute({
      sql: 'UPDATE knowledge_documents SET last_accessed_at = ? WHERE id = ? AND resource_id = ?',
      args: [new Date().toISOString(), documentId, resourceId],
    })
    return this.get(resourceId, documentId)
  }

  async update(
    resourceId: string,
    documentId: string,
    input: { title: string; content: string },
  ): Promise<KnowledgeDocumentDetail | null> {
    validateKnowledgeDocumentContent(input.content)
    await this.init()
    await this.client.execute({
      sql: `UPDATE knowledge_documents SET title = ?, content = ?, updated_at = ?
        WHERE id = ? AND resource_id = ?`,
      args: [input.title, input.content, new Date().toISOString(), documentId, resourceId],
    })
    return this.get(resourceId, documentId)
  }

  async setFavorite(
    resourceId: string,
    documentId: string,
    favorite: boolean,
  ): Promise<KnowledgeDocumentDetail | null> {
    await this.init()
    await this.client.execute({
      sql: 'UPDATE knowledge_documents SET favorite = ? WHERE id = ? AND resource_id = ?',
      args: [favorite ? 1 : 0, documentId, resourceId],
    })
    return this.get(resourceId, documentId)
  }

  async delete(resourceId: string, documentId: string): Promise<boolean> {
    await this.init()
    const result = await this.client.execute({
      sql: 'DELETE FROM knowledge_documents WHERE id = ? AND resource_id = ?',
      args: [documentId, resourceId],
    })
    return result.rowsAffected > 0
  }

  close(): void {
    this.client.close()
  }
}
