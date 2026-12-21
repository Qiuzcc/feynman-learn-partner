import { openServiceKey } from './bailian-credentials'
import { searchScope } from './search-settings'
import type { createCredentials } from './credentials'
import type { BackendPools } from '../../db/pools'
import {
  speechSettings,
  modelConnections,
  webSearchSettings,
} from '../../db/schema'
export async function verifyStoredCredentials(
  db: BackendPools['db'],
  credentials: ReturnType<typeof createCredentials>,
) {
  let verified = 0
  for (const row of await db.select().from(modelConnections)) {
    await openServiceKey(
      db,
      credentials,
      { userId: row.userId, id: row.id, purpose: 'model' },
      row,
    )
    verified++
  }
  for (const row of await db.select().from(webSearchSettings)) {
    await openServiceKey(
      db,
      credentials,
      searchScope(row.userId, row.provider),
      row,
    )
    verified++
  }
  for (const row of await db.select().from(speechSettings)) {
    await openServiceKey(
      db,
      credentials,
      { userId: row.userId, id: row.provider, purpose: 'speech' },
      row,
    )
    verified++
  }
  return verified
}
