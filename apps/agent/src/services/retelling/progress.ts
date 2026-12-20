import type { MemoryStorage } from '@mastra/core/storage'
import type { Report } from '@feynman-learn-partner/contracts'
import { and, eq } from 'drizzle-orm'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import {
  retellingReports as reports,
  retellingSessions as sessions,
} from '../../db/schema'
import { parseProfile, type UserProfile } from '../../mastra/memory/profile'

type Entry = NonNullable<UserProfile['learningProgress']>[string]

function newestFirst(a: Entry, b: Entry) {
  return (
    b.completedAt.localeCompare(a.completedAt) ||
    b.reportId.localeCompare(a.reportId)
  )
}

export function createWriteProgress(
  db: BackendPools['db'],
  memory: Pick<MemoryStorage, 'mergeResourceWorkingMemory'>,
) {
  return async function writeProgress(
    owner: Owner,
    report: Report,
    finishedAt: string,
  ): Promise<void> {
    // 原文可能已删除或改名，只使用已提交的会话快照及其最终报告。
    const [row] = await db
      .select({
        title: sessions.title,
        summary: reports.summary,
        finishedAt: sessions.finishedAt,
      })
      .from(sessions)
      .innerJoin(
        reports,
        and(
          eq(reports.id, sessions.finalReportId),
          eq(reports.userId, sessions.userId),
          eq(reports.sessionId, sessions.id),
          eq(reports.documentId, sessions.documentId),
        ),
      )
      .where(
        and(
          eq(sessions.userId, owner.userId),
          eq(sessions.id, report.sessionId),
          eq(sessions.documentId, report.documentId),
          eq(sessions.status, 'finished'),
          eq(sessions.finalReportId, report.id),
        ),
      )
    if (!row || row.finishedAt?.toISOString() !== finishedAt)
      throw new Error('Final report unavailable')

    const entry = {
      title: row.title,
      summary: row.summary,
      reportId: report.id,
      completedAt: finishedAt,
    }
    await memory.mergeResourceWorkingMemory({
      resourceId: owner.resourceId,
      merge: raw => {
        const profile = parseProfile(raw)
        const progress = profile.learningProgress ?? {}
        const previous = progress[report.documentId]
        if (!previous || newestFirst(entry, previous) < 0)
          progress[report.documentId] = entry
        profile.learningProgress = Object.fromEntries(
          Object.entries(progress)
            .sort(([, a], [, b]) => newestFirst(a, b))
            .slice(0, 5),
        )
        return JSON.stringify(profile)
      },
    })
  }
}
