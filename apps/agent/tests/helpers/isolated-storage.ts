import { randomUUID } from 'node:crypto'
import { createDatabasePools } from '../../src/db/pools'
import { createPostgresStorage } from '../../src/mastra/storage/postgres'
import { databaseEnv } from './postgres'

export function createIsolatedStorage() {
  const pools = createDatabasePools(databaseEnv)
  const schema = `v_${randomUUID().replaceAll('-', '')}`
  return {
    ...pools,
    schema,
    createStore(observabilityPool = pools.observabilityPool) {
      return createPostgresStorage(pools, schema, observabilityPool)
    },
    async close() {
      try {
        const results = await Promise.allSettled(
          [pools.appPool, pools.observabilityPool].map(async pool =>
            pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`),
          ),
        )
        const errors = results.flatMap(result =>
          result.status === 'rejected' ? [result.reason] : [],
        )
        if (errors.length)
          throw new AggregateError(errors, `清理临时 schema ${schema} 失败`)
      } finally {
        await pools.close()
      }
    },
  }
}
