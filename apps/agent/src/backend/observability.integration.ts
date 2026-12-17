import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { prepareBackendDatabase } from './fixture'
import { createBackendStorage } from './storage'
import { createCredentials } from './credentials'

test('关闭观测后业务读写正常，不初始化观测存储', async () => {
  const pools = await prepareBackendDatabase()
  try {
    const backend = await createBackendStorage(pools, [], {
      credentials: createCredentials(randomBytes(32).toString('base64')),
      observabilityEnabled: false,
    })
    try {
      await pools.appPool.query('CREATE TEMP TABLE obs_probe AS SELECT 1')
      assert.equal(pools.observabilityPool.totalCount, 0)
      assert.equal(backend.store.stores.observability, undefined)
      const tables = await pools.appPool.query(
        "select tablename from pg_tables where schemaname='mastra' and tablename ~ '(traces|metrics|logs)$'",
      )
      assert.deepEqual(tables.rows, [])
    } finally {
      await backend.close()
    }
  } finally {
    await pools.close()
  }
})
