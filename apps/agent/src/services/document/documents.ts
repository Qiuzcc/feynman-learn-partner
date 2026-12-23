import type { DocumentObserver } from '../../observability/document-operation'
import type { OperationContext } from '../../observability/operation'
import { guestWorkspaces } from '../../db/schema'
import { limits } from '../guest/limits'
import { activeGuest } from '../guest/workspaces'
import { createHash, randomUUID } from 'node:crypto'
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm'
import type { ReasoningLevel } from '@feynman-learn-partner/contracts'
import type { KnowledgeDocRun } from '../../schemas/workflows'
import type {
  ImportMarkdownInput,
  KnowledgeDocumentDetail,
  KnowledgeDocumentListOptions,
  KnowledgeDocumentSummary,
} from '../../schemas/documents'
import {
  knowledgeDocuments,
  knowledgeRuns,
  modelEntries,
  threadExecutions,
} from '../../db/schema'
import { firstHeadingTitle } from '../../mastra/workflows/knowledge-doc-transcript'
import { ExecutionError } from '../execution/execution'
import type { BackendPools } from '../../db/pools'
import type { Ref } from '../settings/settings'

type StageRef = Ref & { reasoningLevel?: ReasoningLevel }
export type RunRef = {
  runId: string
  threadId: string
  anchorMessageId: string | null
  outline: StageRef
  document: StageRef
}
export type RunRecord = typeof knowledgeRuns.$inferSelect
type Tx = Parameters<Parameters<BackendPools['db']['transaction']>[0]>[0]
export class DocumentError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
function summary(
  row: typeof knowledgeDocuments.$inferSelect,
): KnowledgeDocumentSummary {
  return {
    id: row.id,
    title: row.title,
    favorite: row.favorite,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastAccessedAt: row.lastAccessedAt.toISOString(),
  }
}
function detail(
  row: typeof knowledgeDocuments.$inferSelect,
): KnowledgeDocumentDetail {
  return { ...summary(row), content: row.content }
}

function validateContentLength(content: string) {
  const maxCharacters = 200000
  if (
    !content ||
    content.length > 2 * maxCharacters ||
    Array.from(content).length > maxCharacters
  )
    throw new DocumentError(400, 'Invalid content length')
}

// 下划线标题必须以普通段落开始。列表、引用等块后面的 --- 是分隔线。
function setextCandidate(line: string): string {
  if (!/^ {0,3}\S/.test(line)) return ''
  const text = line.trim()
  if (
    text.startsWith('>') ||
    /^(?:[-+*]|\d{1,9}[.)]|#{1,6})(?:[ \t]|$)/.test(text)
  )
    return ''
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(text.replace(/[ \t]/g, ''))) return ''
  return text
}

// 导入的笔记可能从任意级别的标题开始，代码块中的 # 注释不作为标题。
function importedTitle(content: string): string | undefined {
  let fence: string | undefined
  let previous = ''
  for (const line of content.split(/\r\n?|\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = undefined
      continue
    }
    if (marker) {
      fence = marker
      previous = ''
      continue
    }
    const title = /^ {0,3}#{1,6}([ \t].*)$/
      .exec(line)?.[1]
      ?.trimEnd()
      .replace(/[ \t]#+$/, '')
      .trim()
    if (title) return title
    if (previous && /^ {0,3}(?:=+|-+)[ \t]*$/.test(line)) return previous
    previous = setextCandidate(line)
  }
}

type DocumentOwner = { userId: string; kind?: 'anonymous' | 'member' }
export async function assertGuestDocumentWrite(
  tx: Tx,
  owner: DocumentOwner,
  content: string,
  creating: boolean,
) {
  if (owner.kind !== 'anonymous') return
  if (Array.from(content).length > limits.characters)
    throw new DocumentError(400, 'guest_document_too_long')
  const [row] = await tx
    .select()
    .from(guestWorkspaces)
    .where(and(eq(guestWorkspaces.userId, owner.userId), activeGuest))
    .for('update')
  if (!row) throw new DocumentError(409, 'identity_changed')
  if (creating) {
    const docs = await tx
      .select({ id: knowledgeDocuments.id })
      .from(knowledgeDocuments)
      .where(eq(knowledgeDocuments.userId, owner.userId))
      .limit(limits.documents)
    if (docs.length >= limits.documents)
      throw new DocumentError(409, 'guest_library_full')
  }
}
export class DocumentStore {
  constructor(
    readonly owner: DocumentOwner,
    private readonly db: BackendPools['db'],
    private readonly observer?: DocumentObserver,
    private readonly operationContext: OperationContext = {},
  ) {}
  private async assertGeneration(tx: Tx, threadId: string, generation: number) {
    const rows = await tx
      .select({ generation: threadExecutions.generation })
      .from(threadExecutions)
      .where(
        and(
          eq(threadExecutions.threadId, threadId),
          eq(threadExecutions.userId, this.owner.userId),
        ),
      )
      .for('update')
    if (!rows[0] || rows[0].generation !== BigInt(generation))
      throw new ExecutionError(409, 'Execution superseded')
  }
  async register(run: RunRef, generation: number) {
    await this.db.transaction(async tx => {
      await this.assertGeneration(tx, run.threadId, generation)
      await tx.insert(knowledgeRuns).values({
        id: run.runId,
        userId: this.owner.userId,
        threadId: run.threadId,
        anchorMessageId: run.anchorMessageId,
        status: 'running',
        modelEntryId: run.outline.modelEntryId,
        connectionId: run.outline.connectionId,
        outlineReasoningLevel: run.outline.reasoningLevel,
        documentModelEntryId: run.document.modelEntryId,
        documentConnectionId: run.document.connectionId,
        documentReasoningLevel: run.document.reasoningLevel,
      })
    })
  }
  async getRun(runId: string): Promise<RunRecord | null> {
    const rows = await this.db
      .select()
      .from(knowledgeRuns)
      .where(
        and(
          eq(knowledgeRuns.id, runId),
          eq(knowledgeRuns.userId, this.owner.userId),
        ),
      )
      .limit(1)
    return rows[0] ?? null
  }
  async generationModels(run: RunRecord) {
    const result: NonNullable<KnowledgeDocRun['generationModels']> = {}
    const ids = [run.modelEntryId, run.documentModelEntryId].filter(
      id => id !== null,
    )
    if (!ids.length) return result
    const models = await this.db
      .select({
        id: modelEntries.id,
        connectionId: modelEntries.connectionId,
        displayName: modelEntries.displayName,
        modelId: modelEntries.modelId,
      })
      .from(modelEntries)
      .where(
        and(
          eq(modelEntries.userId, this.owner.userId),
          inArray(modelEntries.id, ids),
        ),
      )

    for (const model of models) {
      const name = model.displayName?.trim() || model.modelId
      if (
        model.id === run.modelEntryId &&
        model.connectionId === run.connectionId
      ) {
        // 旧任务只保存了一组模型引用，两个阶段都没有记录思考强度。
        if (!run.documentModelEntryId) {
          return { outline: { name }, document: { name } }
        }
        result.outline = { name, reasoningLevel: run.outlineReasoningLevel }
      }
      if (
        model.id === run.documentModelEntryId &&
        model.connectionId === run.documentConnectionId
      ) {
        result.document = { name, reasoningLevel: run.documentReasoningLevel }
      }
    }
    return result
  }
  async listRuns(threadId: string): Promise<RunRecord[]> {
    return this.db
      .select()
      .from(knowledgeRuns)
      .where(
        and(
          eq(knowledgeRuns.userId, this.owner.userId),
          eq(knowledgeRuns.threadId, threadId),
        ),
      )
      .orderBy(desc(knowledgeRuns.createdAt), desc(knowledgeRuns.id))
  }
  // 运行实例持有会话执行权。取消方仅竞争登记行，与保存事务互斥。
  async requestCancellation(
    runId: string,
    expectedStatus: 'running' | 'suspended',
  ) {
    const [updated] = await this.db
      .update(knowledgeRuns)
      .set({ status: 'cancelling', updatedAt: new Date() })
      .where(
        and(
          eq(knowledgeRuns.id, runId),
          eq(knowledgeRuns.userId, this.owner.userId),
          eq(knowledgeRuns.status, expectedStatus),
        ),
      )
      .returning()
    return updated
  }
  async updateRun(
    runId: string,
    values: Partial<
      Pick<
        RunRecord,
        | 'status'
        | 'suspendedStep'
        | 'blockedCode'
        | 'blockedScope'
        | 'blockedService'
        | 'blockedStage'
        | 'savedAt'
        | 'updatedAt'
      >
    >,
    generation: number,
  ): Promise<void> {
    const changed = await this.db.transaction(async tx => {
      const current = await tx
        .select({ threadId: knowledgeRuns.threadId })
        .from(knowledgeRuns)
        .where(
          and(
            eq(knowledgeRuns.id, runId),
            eq(knowledgeRuns.userId, this.owner.userId),
          ),
        )
        .limit(1)
      if (!current[0]) throw new DocumentError(404, 'Run not found')
      await this.assertGeneration(tx, current[0].threadId, generation)
      const runs = await tx
        .select()
        .from(knowledgeRuns)
        .where(
          and(
            eq(knowledgeRuns.id, runId),
            eq(knowledgeRuns.userId, this.owner.userId),
          ),
        )
        .for('update')
      const run = runs[0]
      if (!run) throw new DocumentError(404, 'Run not found')
      if (['completed', 'failed', 'cancelled'].includes(run.status)) return
      if (run.status === 'cancelling' && values.status !== 'cancelled') return
      await tx
        .update(knowledgeRuns)
        .set(values)
        .where(
          and(
            eq(knowledgeRuns.id, runId),
            eq(knowledgeRuns.userId, this.owner.userId),
          ),
        )
      return true
    })
    if (
      changed &&
      (values.status === 'failed' ||
        values.status === 'completed' ||
        values.status === 'cancelled')
    ) {
      this.observer?.start(runId, generation, this.operationContext)
      this.observer?.committed(runId, generation, {
        outcome: values.status === 'completed' ? 'succeeded' : values.status,
      })
    }
  }
  async savedDocument(runId: string) {
    const rows = await this.db
      .select()
      .from(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.runId, runId),
          eq(knowledgeDocuments.userId, this.owner.userId),
        ),
      )
      .limit(1)
    return rows[0] ?? null
  }
  async importMarkdown({
    fileName,
    content,
  }: ImportMarkdownInput): Promise<KnowledgeDocumentDetail> {
    const stem = /^([^/\\]+)\.(?:md|markdown)$/i.exec(fileName)?.[1]?.trim()
    if (!stem || /[\p{Cc}\p{Cs}]/u.test(fileName))
      throw new DocumentError(400, 'Invalid Markdown file name')
    validateContentLength(content)
    if (!content.trim() || /(?![\t\r\n])[\p{Cc}\p{Cs}]/u.test(content))
      throw new DocumentError(400, 'Invalid Markdown text')
    return this.db.transaction(async tx => {
      await assertGuestDocumentWrite(tx, this.owner, content, true)
      const [row] = await tx
        .insert(knowledgeDocuments)
        .values({
          id: randomUUID(),
          userId: this.owner.userId,
          sourceType: 'imported',
          title: importedTitle(content) ?? stem,
          content,
        })
        .returning()
      return detail(row!)
    })
  }
  async save(
    runId: string,
    title: string,
    content: string,
    generation: number,
  ) {
    this.observer?.saving(runId, generation)
    validateContentLength(content)
    let won = false
    const result = await this.db.transaction(async tx => {
      const current = await tx
        .select({ threadId: knowledgeRuns.threadId })
        .from(knowledgeRuns)
        .where(
          and(
            eq(knowledgeRuns.id, runId),
            eq(knowledgeRuns.userId, this.owner.userId),
          ),
        )
        .limit(1)
      if (!current[0]) throw new DocumentError(404, 'Run not found')
      await this.assertGeneration(tx, current[0].threadId, generation)
      const runs = await tx
        .select()
        .from(knowledgeRuns)
        .where(
          and(
            eq(knowledgeRuns.id, runId),
            eq(knowledgeRuns.userId, this.owner.userId),
          ),
        )
        .for('update')
      const run = runs[0]
      if (!run) throw new DocumentError(404, 'Run not found')
      if (['failed', 'cancelling', 'cancelled'].includes(run.status))
        throw new ExecutionError(409, 'Run is not writable')
      const existing = await tx
        .select()
        .from(knowledgeDocuments)
        .where(
          and(
            eq(knowledgeDocuments.runId, runId),
            eq(knowledgeDocuments.userId, this.owner.userId),
          ),
        )
        .limit(1)
      if (existing[0])
        return {
          documentId: existing[0].id,
          savedAt: existing[0].createdAt.toISOString(),
        }
      if (run.savedAt) throw new DocumentError(409, 'Run already saved')
      const id = randomUUID()
      const now = new Date()
      await assertGuestDocumentWrite(tx, this.owner, content, true)
      await tx.insert(knowledgeDocuments).values({
        id,
        userId: this.owner.userId,
        threadId: run.threadId,
        runId,
        title,
        content,
        createdAt: now,
        updatedAt: now,
        lastAccessedAt: now,
      })
      await tx
        .update(knowledgeRuns)
        .set({
          status: 'completed',
          savedAt: now,
          suspendedStep: null,
          updatedAt: now,
        })
        .where(eq(knowledgeRuns.id, runId))
      won = true
      return { documentId: id, savedAt: now.toISOString() }
    })
    if (won)
      this.observer?.committed(runId, generation, { outcome: 'succeeded' })
    return result
  }
  async list(
    options: KnowledgeDocumentListOptions,
  ): Promise<KnowledgeDocumentSummary[]> {
    if (
      !['recent', 'favorites'].includes(options.tab) ||
      !['recent', 'created'].includes(options.sort)
    )
      throw new DocumentError(400, 'Invalid list options')
    const query = options.query.trim()
    if (Array.from(query).length > 100)
      throw new DocumentError(400, 'Query too long')
    // ILIKE 默认用反斜杠转义。用户输入的通配符也应按字面搜索。
    const pattern = '%' + query.replace(/[\\%_]/g, '\\$&') + '%'
    const where = and(
      eq(knowledgeDocuments.userId, this.owner.userId),
      options.tab === 'favorites'
        ? eq(knowledgeDocuments.favorite, true)
        : undefined,
      query
        ? or(
            ilike(knowledgeDocuments.title, pattern),
            ilike(knowledgeDocuments.content, pattern),
          )
        : undefined,
    )
    const order =
      options.sort === 'created'
        ? desc(knowledgeDocuments.createdAt)
        : desc(knowledgeDocuments.lastAccessedAt)
    const rows = await this.db
      .select()
      .from(knowledgeDocuments)
      .where(where)
      .orderBy(order, desc(knowledgeDocuments.id))
    return rows.map(summary)
  }
  async snapshot(tx: Tx, id: string) {
    const row = await this.get(id, tx)
    return {
      documentId: row.id,
      title: row.title,
      markdown: row.content,
      contentVersion: createHash('sha256').update(row.content).digest('hex'),
    }
  }
  private async get(id: string, tx?: Tx) {
    const query = (tx ?? this.db)
      .select()
      .from(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.id, id),
          eq(knowledgeDocuments.userId, this.owner.userId),
        ),
      )
      .limit(1)
    const rows = await (tx ? query.for('share') : query)
    if (!rows[0]) throw new DocumentError(404, 'Document not found')
    return rows[0]
  }
  async visit(id: string) {
    const old = await this.get(id)
    const rows = await this.db
      .update(knowledgeDocuments)
      .set({ lastAccessedAt: new Date() })
      .where(
        and(
          eq(knowledgeDocuments.id, id),
          eq(knowledgeDocuments.userId, this.owner.userId),
        ),
      )
      .returning()
    return detail(rows[0] ?? old)
  }
  async update(id: string, content: string) {
    validateContentLength(content)
    const old = await this.get(id)
    return this.db.transaction(async tx => {
      await assertGuestDocumentWrite(tx, this.owner, content, false)
      const rows = await tx
        .update(knowledgeDocuments)
        .set({
          content,
          title:
            (old.sourceType === 'imported'
              ? importedTitle(content)
              : firstHeadingTitle(content)) ?? old.title,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(knowledgeDocuments.id, id),
            eq(knowledgeDocuments.userId, this.owner.userId),
          ),
        )
        .returning()
      return detail(rows[0]!)
    })
  }
  async setFavorite(id: string, favorite: boolean) {
    await this.get(id)
    const rows = await this.db
      .update(knowledgeDocuments)
      .set({ favorite, updatedAt: new Date() })
      .where(
        and(
          eq(knowledgeDocuments.id, id),
          eq(knowledgeDocuments.userId, this.owner.userId),
        ),
      )
      .returning()
    return detail(rows[0]!)
  }
  async delete(id: string) {
    await this.get(id)
    await this.db
      .delete(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.id, id),
          eq(knowledgeDocuments.userId, this.owner.userId),
        ),
      )
  }
}
export function documentsFor(
  owner: DocumentOwner,
  db: BackendPools['db'],
  observer?: DocumentObserver,
  context?: OperationContext,
) {
  return new DocumentStore(owner, db, observer, context)
}
