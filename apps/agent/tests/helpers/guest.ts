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
