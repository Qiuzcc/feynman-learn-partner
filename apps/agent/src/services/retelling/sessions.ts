import { randomUUID } from 'node:crypto'
import { and, desc, eq, sql } from 'drizzle-orm'
import type { SessionView, Report } from '@feynman-learn-partner/contracts'
import type {
  CreateRetellingInput,
  PatchRetellingInput,
  SessionDetail,
} from '../../schemas/retellings'
import type { BackendPools } from '../../db/pools'
import {
  retellingSessions as sessions,
  retellingReports as reports,
  retellingSegments as segments,
} from '../../db/schema'
import { documentsFor } from '../document/documents'

type Db = BackendPools['db']
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Session = typeof sessions.$inferSelect

export class RetellingError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 413 | 502,
    message: string,
    readonly code?:
      'assessment_busy' | 'model_not_configured' | 'empty_transcript',
  ) {
    super(message)
  }
}

// 会话历史只读公开结果，避免每次恢复时带出所有轮次的完整转写快照。
export const reportColumns = {
  id: reports.id,
  sessionId: reports.sessionId,
  documentId: reports.documentId,
  contentVersion: reports.contentVersion,
  transcriptVersion: reports.transcriptVersion,
  round: reports.round,
  createdAt: reports.createdAt,
  summary: reports.summary,
  changes: reports.changes,
  followUpQuestions: reports.followUpQuestions,
  knowledgePoints: reports.knowledgePoints,
  mastered: reports.mastered,
  total: reports.total,
}

export function reportView(
  row: Omit<typeof reports.$inferSelect, 'userId' | 'transcript'>,
): Report {
  return { ...row, createdAt: row.createdAt.toISOString() }
}

function checkEpoch(
  row: Pick<Session, 'epoch' | 'streamState'>,
  epoch: number,
) {
  if (row.streamState !== 'recording' || row.epoch !== epoch)
    throw new RetellingError(409, 'Stream superseded')
}

export function sessionsFor(owner: { userId: string }, db: Db) {
  const { userId } = owner
  const owned = (id: string) =>
    and(eq(sessions.id, id), eq(sessions.userId, userId))
  const inSession = (id: string) =>
    and(eq(segments.sessionId, id), eq(segments.userId, userId))

  async function readSegments(tx: Tx, id: string) {
    const rows = await tx
      .select({
        number: segments.number,
        id: segments.id,
        text: segments.text,
        durationMs: segments.durationMs,
      })
      .from(segments)
      .where(inSession(id))
      .orderBy(segments.number)
    return {
      lastNumber: rows.at(-1)?.number ?? 0,
      items: rows.map(({ id, text, durationMs }) => ({ id, text, durationMs })),
    }
  }

  async function contents(tx: Tx, row: Session) {
    const { items, lastNumber } = await readSegments(tx, row.id)
    return {
      id: row.id,
      documentId: row.documentId,
      title: row.title,
      markdown: row.markdown,
      contentVersion: row.contentVersion,
      mode: row.mode,
      revision: row.revision,
      transcriptVersion: row.transcriptVersion,
      streamState: row.streamState,
      // 开始新段时先分配段号，首次确认前没有片段记录，中间也可能跳过空段。
      emptyCurrentSegment: row.segmentNumber > lastNumber,
      segments: items,
      status: row.status,
      finalReportId: row.finalReportId,
      finishedAt: row.finishedAt?.toISOString() ?? null,
      memoryStatus: row.memoryStatus,
    }
  }

  const inReportHistory = (id: string) =>
    and(eq(reports.userId, userId), eq(reports.sessionId, id))

  async function view(tx: Tx, row: Session): Promise<SessionView> {
    const history = await tx
      .select(reportColumns)
      .from(reports)
      .where(inReportHistory(row.id))
      .orderBy(reports.round)
    return { ...(await contents(tx, row)), reports: history.map(reportView) }
  }

  // 所有片段写入首先锁定所属会话，读视图也在同一事务中取片段。
  async function load(tx: Tx, id: string, lock: 'share' | 'update') {
    const [row] = await tx.select().from(sessions).where(owned(id)).for(lock)
    if (!row) throw new RetellingError(404, 'Session not found')
    if (lock === 'update' && row.status !== 'draft')
      throw new RetellingError(409, 'Session finished')
    return row
  }

  async function save(
    tx: Tx,
    row: Session,
    changes: Partial<
      Pick<
        Session,
        | 'mode'
        | 'epoch'
        | 'segmentNumber'
        | 'streamState'
        | 'transcriptVersion'
        | 'revision'
      >
    >,
  ) {
    const [updated] = await tx
      .update(sessions)
      .set({
        ...changes,
        ...((changes.transcriptVersion !== undefined ||
          changes.epoch !== undefined) && {
          assessmentToken: null,
          assessmentExpiresAt: null,
        }),
        updatedAt: sql`clock_timestamp()`,
      })
      .where(owned(row.id))
      .returning()
    return view(tx, updated!)
  }

  return {
    create(input: CreateRetellingInput) {
      return db.transaction(async tx => {
        const snapshot = await documentsFor(owner, db).snapshot(
          tx,
          input.documentId,
        )
        const [row] = await tx
          .insert(sessions)
          .values({
            id: randomUUID(),
            userId,
            ...snapshot,
            mode: input.mode,
          })
          .returning()
        return view(tx, row!)
      })
    },

    get(id: string) {
      return db.transaction(async tx => view(tx, await load(tx, id, 'share')))
    },

    detail(id: string): Promise<SessionDetail> {
      return db.transaction(async tx => {
        const row = await load(tx, id, 'share')
        const history = await tx
          .select({ ...reportColumns, transcript: reports.transcript })
          .from(reports)
          .where(inReportHistory(id))
          .orderBy(reports.round)
        return {
          ...(await contents(tx, row)),
          reports: history.map(({ transcript, ...report }) => ({
            ...reportView(report),
            transcript,
          })),
        }
      })
    },

    latestDraft() {
      return db.transaction(async tx => {
        const [row] = await tx
          .select()
          .from(sessions)
          .where(and(eq(sessions.userId, userId), eq(sessions.status, 'draft')))
          .orderBy(desc(sessions.updatedAt), desc(sessions.id))
          .limit(1)
          .for('share')
        return row ? view(tx, row) : null
      })
    },

    patch(id: string, { revision, mode, edits = [] }: PatchRetellingInput) {
      return db.transaction(async tx => {
        const row = await load(tx, id, 'update')
        if (
          row.revision !== revision ||
          (edits.length && row.streamState === 'recording')
        )
          throw new RetellingError(409, 'Session changed or recording')
        let changed = false
        const seen = new Set<string>()
        for (const { segmentId, text } of edits) {
          if (seen.has(segmentId))
            throw new RetellingError(400, 'Duplicate segment')
          seen.add(segmentId)
          const where = and(inSession(id), eq(segments.id, segmentId))
          const [segment] = await tx
            .select({ text: segments.text })
            .from(segments)
            .where(where)
          if (!segment) throw new RetellingError(404, 'Segment not found')
          if (segment.text === text) continue
          await tx.update(segments).set({ text }).where(where)
          changed = true
        }
        if (!changed && (!mode || mode === row.mode)) return view(tx, row)
        return save(tx, row, {
          ...(mode && { mode }),
          revision: revision + 1,
          ...(changed && { transcriptVersion: row.transcriptVersion + 1 }),
        })
      })
    },

    begin(id: string, revision: number, action: 'new' | 'resume') {
      return db.transaction(async tx => {
        const row = await load(tx, id, 'update')
        if (row.revision !== revision)
          throw new RetellingError(409, 'Session changed')
        // 新代可接管异常退出时遗留的录音。首句确认后再写片段，空段也能保留掉线状态。
        const epoch = row.epoch + 1
        const newSegment =
          action === 'new' ||
          row.streamState === 'idle' ||
          row.streamState === 'segment'
        const session = await save(tx, row, {
          epoch,
          revision: revision + 1,
          streamState: 'recording',
          segmentNumber: row.segmentNumber + (newSegment ? 1 : 0),
        })
        return { ...session, epoch }
      })
    },

    // key 从 1 连续递增，durationMs 为本代累计音频毫秒数，均在重连后重新计。
    append(
      id: string,
      epoch: number,
      key: number,
      text: string,
      durationMs: number,
    ) {
      return db.transaction(async tx => {
        // 确认频率高，只读取流状态与当前转写，不重复加载原文和历轮报告。
        const [row] = await tx
          .select({
            epoch: sessions.epoch,
            streamState: sessions.streamState,
            status: sessions.status,
            revision: sessions.revision,
            segmentNumber: sessions.segmentNumber,
            transcriptVersion: sessions.transcriptVersion,
          })
          .from(sessions)
          .where(owned(id))
          .for('update')
        if (!row) throw new RetellingError(404, 'Session not found')
        if (row.status !== 'draft')
          throw new RetellingError(409, 'Session finished')
        checkEpoch(row, epoch)
        const confirmation = async (transcriptVersion: number) => ({
          id,
          revision: row.revision,
          transcriptVersion,
          segments: (await readSegments(tx, id)).items,
        })
        if (
          !Number.isSafeInteger(key) ||
          key < 1 ||
          !Number.isSafeInteger(durationMs) ||
          durationMs < 0 ||
          durationMs > 2147483647 ||
          !text.trim() ||
          /[\0\p{Cs}]/u.test(text)
        )
          throw new RetellingError(400, 'Invalid confirmation')
        const where = and(inSession(id), eq(segments.number, row.segmentNumber))
        const [current] = await tx.select().from(segments).where(where)
        const sameEpoch = current?.epoch === epoch
        const lastKey = sameEpoch ? current.lastKey : 0
        if (key <= lastKey) return confirmation(row.transcriptVersion)
        const previous = sameEpoch ? current.epochDurationMs : 0
        if (key !== lastKey + 1 || durationMs < previous)
          throw new RetellingError(409, 'Out of order confirmation')
        const values = {
          epoch,
          lastKey: key,
          epochDurationMs: durationMs,
          durationMs: (current?.durationMs ?? 0) + (durationMs - previous),
          text: (current?.text ?? '') + text,
        }
        if (current) await tx.update(segments).set(values).where(where)
        else
          await tx.insert(segments).values({
            id: randomUUID(),
            userId,
            sessionId: id,
            number: row.segmentNumber,
            ...values,
          })
        // 追加只推进转写版本，录音中的查阅方式变更仍可使用当前 revision。
        const transcriptVersion = row.transcriptVersion + 1
        await tx
          .update(sessions)
          .set({ transcriptVersion, updatedAt: sql`clock_timestamp()` })
          .where(owned(id))
        return confirmation(transcriptVersion)
      })
    },

    seal(
      id: string,
      epoch: number,
      reason: 'pause' | 'segment' | 'interrupted',
    ) {
      return db.transaction(async tx => {
        const row = await load(tx, id, 'update')
        checkEpoch(row, epoch)
        return save(tx, row, {
          streamState: reason,
          revision: row.revision + 1,
        })
      })
    },
  }
}
