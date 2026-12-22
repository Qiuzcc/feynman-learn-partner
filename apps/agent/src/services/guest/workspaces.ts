import { eq, and, sql } from 'drizzle-orm'
import { guestWorkspaces as guests, user, session } from '../../db/schema'
import type { BackendPools } from '../../db/pools'
export type Db = BackendPools['db']
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export const activeGuest = and(
  eq(guests.status, 'active'),
  sql`${guests.lastActiveAt}>now()-interval '7 days'`,
)
export async function activateGuest(tx: Tx, userId: string) {
  const [row] = await tx
    .select()
    .from(user)
    .where(eq(user.id, userId))
    .for('update')
  if (!row?.isAnonymous) throw Error('Invalid guest')
  await tx.insert(guests).values({ userId }).onConflictDoNothing()
  const [active] = await tx
    .select()
    .from(guests)
    .where(and(eq(guests.userId, userId), activeGuest))
  if (!active) throw Error('Guest expired')
}
export async function retireGuest(tx: Tx, userId: string) {
  const [row] = await tx
    .select()
    .from(user)
    .where(eq(user.id, userId))
    .for('update')
  if (!row?.isAnonymous) throw Error('Invalid guest')
  await tx
    .update(guests)
    .set({ status: 'retired' })
    .where(and(eq(guests.userId, userId), eq(guests.status, 'active')))
  await tx.delete(session).where(eq(session.userId, userId))
}
export async function touchGuest(db: Pick<Db, 'update'>, userId: string) {
  await db
    .update(guests)
    .set({ lastActiveAt: sql`now()` })
    .where(and(eq(guests.userId, userId), activeGuest))
}
