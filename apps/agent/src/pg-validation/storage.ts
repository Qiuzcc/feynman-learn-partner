import { randomUUID } from 'node:crypto'
import { PostgresStoreVNext } from '@mastra/pg'
import { createDatabasePools } from '../db/pools'

export function createValidationStorage(mode: 'temporary' | 'studio' = 'temporary') {
  const pools = createDatabasePools({
    DATABASE_URL:
      'postgresql://feynman_app:test_app@127.0.0.1:5433/feynman_app',
    OBSERVABILITY_DATABASE_URL:
      'postgresql://feynman_observability:test_observability@127.0.0.1:5433/feynman_observability',
  })
  const schema = mode === 'studio' ? 'mastra_validation_studio' : `v_${randomUUID().replaceAll('-', '')}`
  return {
    ...pools,
    schema,
    createStore(observabilityPool = pools.observabilityPool) {
      return new PostgresStoreVNext({
        id: schema,
        schemaName: schema,
        pool: pools.appPool,
        observability: { pool: observabilityPool },
      })
    },
    async close() {
      try {
        if (mode !== 'temporary') return
        for (const pool of [pools.appPool, pools.observabilityPool]) {
          await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
        }
      } finally {
        await pools.close()
      }
    },
  }
}
