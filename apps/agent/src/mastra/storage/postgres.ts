import { PostgresStoreVNext } from '@mastra/pg'
import type { Pool } from 'pg'
import type { createDatabasePools } from '../../db/pools'

export const observabilityPoolKey = Symbol('observabilityPoolKey')
export type PostgresStorage = PostgresStoreVNext & {
  [observabilityPoolKey]: Pool
}

export function createPostgresStorage(
  pools: Pick<
    ReturnType<typeof createDatabasePools>,
    'appPool' | 'observabilityPool'
  >,
  schema = 'mastra',
  observabilityPool = pools.observabilityPool,
) {
  const store = new PostgresStoreVNext({
    id: schema,
    schemaName: schema,
    pool: pools.appPool,
    observability: { pool: observabilityPool },
  })
  return Object.assign(store, {
    [observabilityPoolKey]: observabilityPool,
  }) as PostgresStorage
}
