import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { prepareBackendDatabase } from '../../helpers/backend'
import { createBackendStorage } from '../../../src/runtime/mastra'
import { createCredentials } from '../../../src/services/settings/credentials'

test('关闭观测后业务读写正常，不初始化观测存储', async () => {
  const pools = await prepareBackendDatabase()
  try {
    const backend = await createBackendStorage(pools, [], {
      credentials: createCredentials(randomBytes(32).toString('base64')),
      observabilityEnabled: false,
    })
    try {
      const thread = await backend.memory.createThread({
        resourceId: randomUUID(),
        title: 'No telemetry',
      })
      await backend.memory.deleteThread(thread.id)
      assert.equal(pools.observabilityPool.totalCount, 0)
      assert.equal(backend.store.stores.observability, undefined)
      const tables = await pools.appPool.query(
        "select tablename from pg_tables where schemaname='mastra' and tablename in ('mastra_span_events','mastra_log_events','mastra_metric_events')",
      )
      assert.deepEqual(tables.rows, [])
    } finally {
      await backend.close()
    }
  } finally {
    await pools.close()
  }
})
