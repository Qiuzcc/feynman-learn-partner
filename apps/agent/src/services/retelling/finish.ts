import { and, desc, eq, sql } from 'drizzle-orm'
import type {
  FinishInput,
  FinishResult,
} from '@feynman-learn-partner/contracts'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import {
  retellingReports as reports,
  retellingSessions as sessions,
} from '../../db/schema'
import type { createWriteProgress } from './progress'
import { reportColumns, reportView, RetellingError } from './sessions'

export function createFinish(
  db: BackendPools['db'],
  writeProgress: ReturnType<typeof createWriteProgress>,
) {
  return async function finish(
    owner: Owner,
    id: string,
    { reportId, transcriptVersion }: FinishInput,
  ): Promise<FinishResult> {
    const owned = and(eq(sessions.id, id), eq(sessions.userId, owner.userId))
    const pending = await db.transaction(async tx => {
      const [row] = await tx
        .select({
          status: sessions.status,
          streamState: sessions.streamState,
          documentId: sessions.documentId,
          contentVersion: sessions.contentVersion,
          transcriptVersion: sessions.transcriptVersion,
          finalReportId: sessions.finalReportId,
          finishedAt: sessions.finishedAt,
          memoryStatus: sessions.memoryStatus,
        })
        .from(sessions)
        .where(owned)
        .for('update')
      if (!row) throw new RetellingError(404, 'Session not found')
      const [latest] = await tx
        .select(reportColumns)
        .from(reports)
        .where(and(eq(reports.sessionId, id), eq(reports.userId, owner.userId)))
        .orderBy(desc(reports.round))
        .limit(1)
      if (
        row.streamState === 'recording' ||
        row.transcriptVersion !== transcriptVersion ||
        !latest ||
        latest.id !== reportId ||
        latest.transcriptVersion !== transcriptVersion ||
        latest.documentId !== row.documentId ||
        latest.contentVersion !== row.contentVersion
      )
        throw new RetellingError(409, '请停止录音并按最新转写评估后再结束')
      if (row.status === 'finished') {
        if (row.finalReportId !== reportId || !row.finishedAt)
          throw new RetellingError(409, 'Final report changed')
        if (row.memoryStatus === 'synced') return null
        return { report: reportView(latest), finishedAt: row.finishedAt }
      }
      const [saved] = await tx
        .update(sessions)
        .set({
          status: 'finished',
          finalReportId: reportId,
          memoryStatus: 'pending',
          finishedAt: sql`date_trunc('milliseconds',clock_timestamp())`,
        })
        .where(owned)
        .returning({ finishedAt: sessions.finishedAt })
      return { report: reportView(latest), finishedAt: saved!.finishedAt! }
    })

    // 先提交结算。记忆库故障或进程退出时，同一请求可安全地重新合并。
    if (pending) {
      try {
        await writeProgress(
          owner,
          pending.report,
          pending.finishedAt.toISOString(),
        )
        await db
          .update(sessions)
          .set({ memoryStatus: 'synced' })
          .where(
            and(
              owned,
              eq(sessions.finalReportId, reportId),
              eq(sessions.memoryStatus, 'pending'),
            ),
          )
      } catch {
        // 并发重试可能已成功，失败的请求不应让客户端退回待同步状态。
        const [synced] = await db
          .select({ id: sessions.id })
          .from(sessions)
          .where(
            and(
              owned,
              eq(sessions.finalReportId, reportId),
              eq(sessions.memoryStatus, 'synced'),
            ),
          )
          .catch(() => [])
        if (!synced) return { status: 'finished', memoryStatus: 'pending' }
      }
    }
    return { status: 'finished', memoryStatus: 'synced' }
  }
}
