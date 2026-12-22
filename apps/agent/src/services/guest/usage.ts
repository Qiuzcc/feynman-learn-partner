import { and, eq, sql, inArray, lte } from 'drizzle-orm'
import {
  guestWorkspaces as guests,
  publicUsageDaily as daily,
  publicUsageReservations as calls,
} from '../../db/schema'
import type { Owner } from '../../auth/identity'
import type { PublicServices, Service } from '../../config/public-services'
import { PublicServiceError } from './errors'
import { activeGuest, type Db, type Tx } from './workspaces'

export type Reservation = typeof calls.$inferSelect
export type Usage = ReturnType<typeof createUsage>
const daySql = sql<string>`(now() at time zone 'Asia/Shanghai')::date::text`
function counters(day: string, service: Service, userId: string) {
  return (['global', 'user'] as const).map(scope => {
    const subject = scope === 'global' ? '*' : userId
    return {
      key: { day, service, scope, subject },
      where: and(
        eq(daily.day, day),
        eq(daily.service, service),
        eq(daily.scope, scope),
        eq(daily.subject, subject),
      ),
    }
  })
}
export function createUsage(db: Db, config: PublicServices) {
  async function transaction<T>(service: Service, fn: (tx: Tx) => Promise<T>) {
    try {
      return await db.transaction(fn)
    } catch (error) {
      if (error instanceof PublicServiceError) throw error
      throw new PublicServiceError(service, 'public_service_busy')
    }
  }
  async function allocate(
    owner: Owner,
    service: Service,
    ids: string[],
    amount: number,
    preview = false,
  ) {
    if (owner.kind !== 'anonymous' || !config[service])
      throw new PublicServiceError(service)
    if (!Number.isSafeInteger(amount) || amount < 1)
      throw Error('Invalid reservation')
    return transaction(service, async tx => {
      const [active] = await tx
        .select({
          day: daySql,
          seconds: sql<number>`86400-floor(extract(epoch from (now() at time zone 'Asia/Shanghai')::time))::int`,
        })
        .from(guests)
        .where(and(eq(guests.userId, owner.userId), activeGuest))
        .for('update')
      if (!active) throw new PublicServiceError(service)
      const rows = counters(active.day, service, owner.userId)
      let units =
        service === 'speech' ? Math.min(15, active.seconds, amount) : amount
      for (const { key, where } of rows) {
        if (!preview) await tx.insert(daily).values(key).onConflictDoNothing()
        const [row] = await tx.select().from(daily).where(where).for('update')
        const remaining =
          config.limits[service][key.scope] -
          (row ? row.used + row.reserved : 0)
        if (service === 'speech') units = Math.min(units, remaining)
        if (units < 1 || remaining < units)
          throw new PublicServiceError(
            service,
            'public_quota_exhausted',
            key.scope,
          )
      }
      if (preview) return []
      for (const { where } of rows)
        await tx
          .update(daily)
          .set({ reserved: sql`${daily.reserved}+${units}` })
          .where(where)
      return tx
        .insert(calls)
        .values(
          ids.map(callId => ({
            callId,
            day: active.day,
            service,
            userId: owner.userId,
            units: ids.length > 1 ? 1 : units,
            expiresAt: sql`now()+interval '2 minutes'`,
          })),
        )
        .returning()
    })
  }
  async function reserve(
    owner: Owner,
    service: Service,
    units: number,
    id: string,
  ) {
    return (await allocate(owner, service, [id], units))[0]!
  }
  async function reserveGroup(owner: Owner, service: Service, ids: string[]) {
    if (service === 'speech' || !ids.length) throw Error('Invalid group')
    return allocate(owner, service, ids, ids.length)
  }
  async function check(owner: Owner, service: Service, units = 1) {
    if (owner.kind === 'anonymous')
      await allocate(owner, service, [], units, true)
  }
  async function available(owner: Owner, service: Service) {
    try {
      await check(owner, service)
      return true
    } catch (e) {
      if (e instanceof PublicServiceError && e.status !== 503) return false
      throw e
    }
  }
  async function markSent(callId: string, service: Service = 'model') {
    return transaction(service, async tx => {
      const [row] = await tx
        .update(calls)
        .set({ status: 'sent' })
        .where(
          and(
            eq(calls.callId, callId),
            eq(calls.status, 'reserved'),
            sql`${calls.expiresAt}>now()`,
            sql`exists(select 1 from app.guest_workspaces g where g.user_id=${calls.userId} and g.status='active')`,
          ),
        )
        .returning()
      if (!row) throw new PublicServiceError(service, 'public_service_busy')
    })
  }
  async function settle(callId: string, used?: number) {
    return transaction('model', async tx => {
      const [row] = await tx
        .select()
        .from(calls)
        .where(eq(calls.callId, callId))
        .for('update')
      if (!row || row.status === 'settled' || row.status === 'released')
        return false
      const actual =
        row.status === 'reserved'
          ? 0
          : row.service === 'speech'
            ? Math.min(row.units, Math.max(0, Math.ceil(used ?? row.units)))
            : row.units
      for (const { where } of counters(row.day, row.service, row.userId)) {
        await tx
          .update(daily)
          .set({
            reserved: sql`${daily.reserved}-${row.units}`,
            used: sql`${daily.used}+${actual}`,
          })
          .where(where)
      }
      await tx
        .update(calls)
        .set({ status: actual ? 'settled' : 'released', used: actual })
        .where(eq(calls.callId, callId))
      return true
    })
  }
  async function recoverExpired() {
    const rows = await db
      .select({ id: calls.callId })
      .from(calls)
      .where(
        and(
          inArray(calls.status, ['sent', 'reserved']),
          lte(calls.expiresAt, sql`now()`),
        ),
      )
      .limit(100)
    let count = 0
    for (const { id } of rows) if (await settle(id)) count++
    return count
  }
  return {
    reserve,
    reserveSpeech: (owner: Owner, id: string) =>
      reserve(owner, 'speech', 15, id),
    reserveGroup,
    check,
    available,
    markSent,
    settle,
    recoverExpired,
  }
}
