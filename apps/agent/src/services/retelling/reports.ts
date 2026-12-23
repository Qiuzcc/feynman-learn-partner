import type { Telemetry } from '../../observability/telemetry'
import type { OperationContext } from '../../observability/operation'
import { classifyPublicIssue } from '../../observability/public-issue'
import { publicError } from '../guest/errors'
import { activeGuest } from '../guest/workspaces'
import { guestWorkspaces } from '../../db/schema'
import { randomUUID } from 'node:crypto'
import { and, desc, eq, sql } from 'drizzle-orm'
import type { Report } from '@feynman-learn-partner/contracts'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import {
  retellingReports as reports,
  retellingSegments as segments,
  retellingSessions as sessions,
} from '../../db/schema'
import type { BackendRuntime } from '../../runtime/runtime'
import { assess } from './assessment'
import { RetellingError, reportColumns, reportView } from './sessions'

type Db = BackendPools['db']
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type DocumentVersion = Pick<Report, 'documentId' | 'contentVersion'>

async function readChecklist(
  tx: Tx,
  userId: string,
  { documentId, contentVersion }: DocumentVersion,
) {
  const [report] = await tx
    .select({ points: reports.knowledgePoints })
    .from(reports)
    .where(
      and(
        eq(reports.userId, userId),
        eq(reports.documentId, documentId),
        eq(reports.contentVersion, contentVersion),
      ),
    )
    .orderBy(desc(reports.createdAt), desc(reports.id))
    .limit(1)
  return report?.points.map(({ id, name }) => ({ id, name })) ?? null
}

const released = { assessmentToken: null, assessmentExpiresAt: null }

export function createSaveReport(
  db: Db,
  resolveModel: BackendRuntime['resolveDefaultGeneration'],
  telemetry?: Telemetry,
) {
  return async function saveReport(
    owner: Owner,
    sessionId: string,
    transcriptVersion: number,
    context: OperationContext = {},
  ): Promise<Report> {
    const { userId } = owner
    const owned = and(eq(sessions.id, sessionId), eq(sessions.userId, userId))
    const token = randomUUID()

    // 跨实例认领。进程异常退出后可重新认领，租期覆盖单次模型调用的超时。
    const claim = await db.transaction(async tx => {
      const [session] = await tx
        .select({
          documentId: sessions.documentId,
          contentVersion: sessions.contentVersion,
          markdown: sessions.markdown,
          status: sessions.status,
          streamState: sessions.streamState,
          transcriptVersion: sessions.transcriptVersion,
          busy: sql<boolean>`${sessions.assessmentExpiresAt}>clock_timestamp()`,
        })
        .from(sessions)
        .where(owned)
        .for('update')
      if (!session) throw new RetellingError(404, 'Session not found')
      if (
        session.status !== 'draft' ||
        session.streamState === 'recording' ||
        session.transcriptVersion !== transcriptVersion
      )
        throw new RetellingError(409, '复述已变化或仍在录音，请刷新后再评估')
      const [previous] = await tx
        .select(reportColumns)
        .from(reports)
        .where(
          and(eq(reports.sessionId, sessionId), eq(reports.userId, userId)),
        )
        .orderBy(desc(reports.round))
        .limit(1)
      if (previous?.transcriptVersion === transcriptVersion)
        return { existing: reportView(previous) }
      if (session.busy)
        throw new RetellingError(
          409,
          '本轮正在评估，请稍后再试',
          'assessment_busy',
        )

      const rows = await tx
        .select({ text: segments.text })
        .from(segments)
        .where(
          and(eq(segments.sessionId, sessionId), eq(segments.userId, userId)),
        )
        .orderBy(segments.number)
      const transcript = rows.map(row => row.text).filter(text => text.trim())
      if (!transcript.length)
        throw new RetellingError(
          409,
          '请先录制有效的复述内容',
          'empty_transcript',
        )
      const checklist = await readChecklist(tx, userId, session)
      await tx
        .update(sessions)
        .set({
          assessmentToken: token,
          assessmentExpiresAt: sql`clock_timestamp()+interval '3 minutes'`,
          updatedAt: sessions.updatedAt,
        })
        .where(owned)
      return { session, previous, transcript, checklist }
    })
    if (claim.existing) return claim.existing

    const op = telemetry?.beginOperation('retelling.assess', {
      ...context,
      actor: owner.kind,
    })
    op?.mark('assessment')
    const { session, transcript, previous, checklist } = claim
    const { documentId, contentVersion, markdown } = session
    try {
      const { model, providerOptions, contextLimit } = await resolveModel(
        owner,
      ).catch(error => {
        if (publicError(error)) throw publicError(error)
        throw new RetellingError(
          409,
          '请在设置中配置可用的默认模型后再评估',
          'model_not_configured',
        )
      })
      const result = await assess(
        {
          markdown,
          transcript,
          previous: previous
            ? {
                summary: previous.summary,
                changes: previous.changes,
                followUpQuestions: previous.followUpQuestions,
                knowledgePoints: previous.knowledgePoints,
                mastered: previous.mastered,
                total: previous.total,
              }
            : null,
          checklist,
          providerOptions,
          contextLimit,
        },
        model,
      )

      op?.mark('save')
      const report = await db.transaction(async tx => {
        if (owner.kind === 'anonymous') {
          const [active] = await tx
            .select()
            .from(guestWorkspaces)
            .where(and(activeGuest, eq(guestWorkspaces.userId, userId)))
            .for('share')
          if (!active) throw new RetellingError(409, 'identity_changed')
        }
        const key = JSON.stringify([userId, documentId, contentVersion])
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${key},0))`,
        )
        const [current] = await tx
          .select({ id: sessions.id })
          .from(sessions)
          .where(
            and(
              owned,
              eq(sessions.assessmentToken, token),
              eq(sessions.status, 'draft'),
              eq(sessions.transcriptVersion, transcriptVersion),
              eq(sessions.documentId, documentId),
              eq(sessions.contentVersion, contentVersion),
              sql`${sessions.streamState} <> 'recording' and ${sessions.assessmentExpiresAt} > clock_timestamp()`,
            ),
          )
          .for('update')
        if (!current)
          throw new RetellingError(409, '评估已过期，请按最新转写重新提交')
        const latest = await readChecklist(tx, userId, session)
        if (JSON.stringify(latest) !== JSON.stringify(checklist))
          throw new RetellingError(409, '知识点清单已更新，请重新提交')
        const [saved] = await tx
          .insert(reports)
          .values({
            id: randomUUID(),
            userId,
            sessionId,
            documentId,
            contentVersion,
            transcriptVersion,
            transcript,
            round: (previous?.round ?? 0) + 1,
            ...result,
          })
          .returning(reportColumns)
        await tx
          .update(sessions)
          .set({ ...released, updatedAt: sql`clock_timestamp()` })
          .where(owned)
        return reportView(saved!)
      })
      op?.finish({ outcome: 'succeeded' })
      return report
    } catch (error) {
      const issue = classifyPublicIssue(publicError(error)?.payload())
      if (issue) op?.issue(issue)
      op?.finish(
        issue ??
          (error instanceof RetellingError && error.status === 409
            ? { outcome: 'rejected' }
            : { outcome: 'failed', code: 'unknown' }),
      )
      // 仅释放自己的认领，纠错后的新请求可能已经开始。
      const [cleared] = await db
        .update(sessions)
        .set({ ...released, updatedAt: sessions.updatedAt })
        .where(and(owned, eq(sessions.assessmentToken, token)))
        .returning({ id: sessions.id })
      if (!cleared)
        throw new RetellingError(409, '评估已过期，请按最新转写重新提交')
      throw error
    }
  }
}
