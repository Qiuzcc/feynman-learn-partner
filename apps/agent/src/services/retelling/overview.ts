import { and, between, desc, eq, or, sql } from 'drizzle-orm'
import type { Overview, SessionSummary } from '@feynman-learn-partner/contracts'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import {
  knowledgeDocuments as documents,
  retellingReports as reports,
  retellingSessions as sessions,
} from '../../db/schema'
import { RetellingError } from './sessions'

type Db = BackendPools['db']
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

function completed(db: Db | Tx, userId: string, documentId?: string) {
  return db
    .select({
      id: sessions.id,
      documentId: sessions.documentId,
      title: sessions.title,
      deleted: sql<boolean>`${documents.id} is null`.as('deleted'),
      finishedAt: sessions.finishedAt,
      finalReportId: sessions.finalReportId,
      memoryStatus: sessions.memoryStatus,
      transcriptVersion: sessions.transcriptVersion,
      summary: reports.summary,
      round: reports.round,
      knowledgePoints: reports.knowledgePoints,
      mastered: reports.mastered,
      total: reports.total,
      followUpQuestions: reports.followUpQuestions,
      completedCount:
        sql<number>`count(*) over (partition by ${sessions.documentId})`
          .mapWith(Number)
          .as('completed_count'),
      rank: sql<number>`row_number() over (partition by ${sessions.documentId} order by ${sessions.finishedAt} desc, ${sessions.finalReportId} desc)`.as(
        'position',
      ),
    })
    .from(sessions)
    .innerJoin(
      reports,
      and(
        eq(reports.id, sessions.finalReportId),
        eq(reports.userId, sessions.userId),
        eq(reports.sessionId, sessions.id),
        eq(reports.documentId, sessions.documentId),
        eq(reports.contentVersion, sessions.contentVersion),
        eq(reports.transcriptVersion, sessions.transcriptVersion),
      ),
    )
    .leftJoin(
      documents,
      and(
        eq(documents.id, sessions.documentId),
        eq(documents.userId, sessions.userId),
      ),
    )
    .where(
      and(
        eq(sessions.userId, userId),
        eq(sessions.status, 'finished'),
        documentId ? eq(sessions.documentId, documentId) : undefined,
      ),
    )
    .as('completed')
}

function summary(
  row: Awaited<ReturnType<typeof completedRows>>[number],
): SessionSummary {
  const {
    rank,
    completedCount,
    finishedAt,
    finalReportId,
    memoryStatus,
    knowledgePoints,
    ...fields
  } = row
  if (
    !finishedAt ||
    !finalReportId ||
    (memoryStatus !== 'synced' && memoryStatus !== 'pending')
  )
    throw new Error('Invalid finished session')
  const statusCounts = {
    mastered: 0,
    partial: 0,
    misunderstood: 0,
    unverified: 0,
  }
  for (const point of knowledgePoints) statusCounts[point.status]++
  return {
    ...fields,
    statusCounts,
    finishedAt: finishedAt.toISOString(),
    finalReportId,
    memoryStatus,
  }
}

function completedRows(
  db: Db | Tx,
  userId: string,
  documentId?: string,
  day?: number,
) {
  const rows = completed(db, userId, documentId)
  // 只拉取每篇最近一条和本周记录。前后留出时差，再按指定时区的日期精确归组。
  return db
    .select()
    .from(rows)
    .where(
      day === undefined
        ? undefined
        : or(
            eq(rows.rank, 1),
            between(
              rows.finishedAt,
              new Date(day - 7 * 86400000),
              new Date(day + 2 * 86400000),
            ),
          ),
    )
    .orderBy(desc(rows.finishedAt), desc(rows.finalReportId))
}

export function overviewFor({ userId }: Owner, db: Db) {
  return {
    async history(documentId: string): Promise<SessionSummary[]> {
      const rows = await completedRows(db, userId, documentId)
      if (!rows.length) {
        const [doc] = await db
          .select({ id: documents.id })
          .from(documents)
          .where(
            and(eq(documents.userId, userId), eq(documents.id, documentId)),
          )
        if (!doc) {
          const [draft] = await db
            .select({ id: sessions.id })
            .from(sessions)
            .where(
              and(
                eq(sessions.userId, userId),
                eq(sessions.documentId, documentId),
              ),
            )
            .limit(1)
          if (!draft) throw new RetellingError(404, 'Document not found')
        }
      }
      return rows.map(summary)
    },

    async overview(date: string, timeZone: string): Promise<Overview> {
      let localDate: Intl.DateTimeFormat
      try {
        localDate = new Intl.DateTimeFormat('sv-SE', {
          timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        })
      } catch {
        throw new RetellingError(400, 'Invalid time zone')
      }
      const day = Date.parse(date)
      const days: Overview['days'] = Array.from({ length: 7 }, (_, i) => ({
        date: new Date(day + (i - 6) * 86400000).toISOString().slice(0, 10),
        count: 0,
        sessions: [],
      }))
      return db.transaction(
        async tx => {
          const docs = await tx
            .select({ documentId: documents.id, title: documents.title })
            .from(documents)
            .where(eq(documents.userId, userId))
            .orderBy(desc(documents.lastAccessedAt), desc(documents.id))
          const drafts = await tx
            .selectDistinctOn([sessions.documentId], {
              documentId: sessions.documentId,
              title: sessions.title,
              id: sessions.id,
              updatedAt: sessions.updatedAt,
            })
            .from(sessions)
            .where(
              and(eq(sessions.userId, userId), eq(sessions.status, 'draft')),
            )
            .orderBy(
              sessions.documentId,
              desc(sessions.updatedAt),
              desc(sessions.id),
            )
          const result = new Map<string, Overview['documents'][number]>()
          function ensure(
            { documentId, title }: { documentId: string; title: string },
            deleted: boolean,
          ) {
            let item = result.get(documentId)
            if (!item) {
              item = {
                documentId,
                title,
                deleted,
                draftId: null,
                draftUpdatedAt: null,
                completedCount: 0,
                latest: null,
              }
              result.set(documentId, item)
            }
            return item
          }
          for (const doc of docs) ensure(doc, false)
          for (const draft of drafts) {
            const item = ensure(draft, true)
            item.draftId = draft.id
            item.draftUpdatedAt = draft.updatedAt.toISOString()
          }
          let completedDocumentCount = 0
          for (const row of await completedRows(tx, userId, undefined, day)) {
            const record = summary(row)
            const item = ensure(record, record.deleted)
            if (!item.latest) {
              item.latest = record
              item.completedCount = row.completedCount
              completedDocumentCount++
            }
            const date = localDate.format(row.finishedAt!)
            const bucket = days.find(day => day.date === date)
            if (bucket) {
              bucket.sessions.push(record)
              bucket.count++
            }
          }
          return {
            documents: [...result.values()],
            completedDocumentCount,
            days,
          }
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      )
    },
  }
}
