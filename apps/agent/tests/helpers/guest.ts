import { randomUUID } from 'node:crypto'
import { user } from '../../src/db/schema'
import { activateGuest, type Db } from '../../src/services/guest/workspaces'
export async function seedGuest(db: Db) {
  const userId = randomUUID()
  await db.transaction(async tx => {
    await tx.insert(user).values({
      id: userId,
      email: userId + '@guest.invalid',
      name: 'guest',
      isAnonymous: true,
    })
    await activateGuest(tx, userId)
  })
  return { userId, resourceId: userId, kind: 'anonymous' as const }
}
import { createAuth, type AuthOptions } from '../../src/auth/auth'
export async function guestSession(
  options: Omit<AuthOptions, 'db'> & { pools: { db: Db } },
) {
  const db = options.pools.db
  const auth = createAuth({ ...options, db })
  const res = await auth.api.signInAnonymous({
    asResponse: true,
    headers: new Headers({ origin: options.baseURL }),
  })
  if (!res.ok) throw Error('Cannot seed guest')
  const { user } = await res.json()
  await db.transaction(tx => activateGuest(tx, user.id))
  return {
    id: user.id as string,
    email: user.email as string,
    cookie: res.headers
      .getSetCookie()
      .map(v => v.split(';')[0])
      .join('; '),
  }
}
