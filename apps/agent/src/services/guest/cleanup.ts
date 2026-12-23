import { noopTelemetry, type Telemetry } from '../../observability/telemetry'
import { and, eq, sql } from 'drizzle-orm'
import { guestWorkspaces as guests, user, session } from '../../db/schema'
import type { Db, Tx } from './workspaces'
import type { Usage } from './usage'
export interface GuestStorage {
  purge(tx: Tx, userId: string): Promise<void>
}

export function createGuestCleanup(
  db: Db,
  storage: GuestStorage,
  usage: Usage,
  telemetry: Telemetry = noopTelemetry,
) {
  let pending: Promise<number> | undefined
  let closing = false
  async function sweep() {
    const op = telemetry.beginOperation('guest.cleanup', {})
    op.mark('cleanup')
    let partial = false
    try {
      await usage.recoverExpired()
      await db.execute(
        sql`delete from app.public_usage_reservations where day<(now() at time zone 'Asia/Shanghai')::date and status in ('settled','released')`,
      )
      await db.execute(
        sql`delete from app.public_usage_daily where day<(now() at time zone 'Asia/Shanghai')::date and reserved=0`,
      )
      await db.execute(sql`insert into app.guest_workspaces(user_id,status)
 select id,'retired' from auth."user" u where is_anonymous and created_at<now()-interval '10 minutes' and not exists(select 1 from app.guest_workspaces g where g.user_id=u.id) limit 25 on conflict do nothing`)
      const batch = await db.transaction(async tx => {
        const rows = await tx.execute<{
          user_id: string
        }>(sql`select g.user_id from app.guest_workspaces g join auth."user" u on g.user_id=u.id
 where u.is_anonymous and (g.status='retired' or g.status='active' and g.last_active_at<=now()-interval '7 days' or g.status='deleting' and g.lease_until<=now())
 and (g.retry_at is null or g.retry_at<=now()) order by g.last_active_at limit 25 for update of g skip locked`)
        for (const { user_id: id } of rows.rows) {
          await tx
            .update(guests)
            .set({
              status: 'deleting',
              cleanupStage: 'storage',
              leaseUntil: sql`now()+interval '5 minutes'`,
            })
            .where(eq(guests.userId, id))
          await tx.delete(session).where(eq(session.userId, id))
        }
        return rows.rows
      })
      let deleted = 0
      for (const { user_id: id } of batch) {
        if (closing) break
        try {
          const ok = await db.transaction(async tx => {
            const [account] = await tx
              .select()
              .from(user)
              .where(and(eq(user.id, id), eq(user.isAnonymous, true)))
              .for('update')
            if (!account) return false
            const [row] = await tx
              .select()
              .from(guests)
              .where(and(eq(guests.userId, id), eq(guests.status, 'deleting')))
              .for('update')
            if (!row) return false
            const busy =
              await tx.execute(sql`select 1 from app.public_usage_reservations where user_id=${id} and status in ('reserved','sent')
 union all select 1 from app.retelling_sessions where user_id=${id} and (assessment_expires_at>now() or stream_state='recording' and updated_at>now()-interval '5 minutes') limit 1`)
            if (busy.rowCount) throw Error('Guest busy')
            await storage.purge(tx, id)
            await tx
              .delete(user)
              .where(and(eq(user.id, id), eq(user.isAnonymous, true)))
            return true
          })
          if (ok) deleted++
        } catch {
          partial = true
          await db
            .update(guests)
            .set({
              status: 'retired',
              retryAt: sql`now()+interval '1 minute'`,
              leaseUntil: null,
            })
            .where(and(eq(guests.userId, id), eq(guests.status, 'deleting')))
        }
      }
      op.finish({
        deletedCount: deleted,
        outcome: partial ? 'failed' : closing ? 'cancelled' : 'succeeded',
      })
      return deleted
    } catch (e) {
      op.finish({ outcome: 'failed', code: 'storage' })
      throw e
    }
  }
  function runOnce() {
    if (closing) return Promise.resolve(0)
    return (pending ??= sweep().finally(() => {
      pending = undefined
    }))
  }
  return {
    runOnce,
    async stop() {
      closing = true
      await pending?.catch(() => {})
    },
  }
}
