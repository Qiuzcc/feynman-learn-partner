import { createDatabasePools } from '../db/pools'
import { prepareIdentityDatabase } from '../db/test-postgres'

export type BackendPools = Awaited<ReturnType<typeof prepareIdentityDatabase>>

export async function prepareBackendDatabase(): Promise<BackendPools> {
  return prepareIdentityDatabase()
}
