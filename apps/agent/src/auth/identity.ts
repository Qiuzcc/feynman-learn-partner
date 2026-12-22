import type { Auth } from './auth'
import { and, eq } from 'drizzle-orm'
import { user, guestWorkspaces as guests } from '../db/schema'
import { activeGuest, type Db } from '../services/guest/workspaces'

export type Owner = Readonly<{
  userId: string
  resourceId: string
  kind: 'member' | 'anonymous'
}>
export async function ownerById(
  db: Pick<Db, 'select'>,
  userId: string,
): Promise<Owner | null> {
  const [row] = await db
    .select({ anonymous: user.isAnonymous, guest: guests.userId })
    .from(user)
    .leftJoin(guests, and(eq(guests.userId, user.id), activeGuest))
    .where(eq(user.id, userId))
  if (!row || (row.anonymous && !row.guest)) return null
  return {
    userId,
    resourceId: userId,
    kind: row.anonymous ? 'anonymous' : 'member',
  }
}
export async function resolveIdentity(
  auth: Auth,
  headers: Headers,
): Promise<Owner | null> {
  const session = await auth.api.getSession({ headers })
  return session ? ownerById(auth.ownerDb, session.user.id) : null
}
