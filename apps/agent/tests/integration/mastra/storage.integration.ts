import assert from 'node:assert/strict'
import test from 'node:test'
import type { Pool } from 'pg'
import { createIsolatedStorage } from '../../helpers/isolated-storage'

async function tables(pool: Pool, schema: string) {
  const { rows } = await pool.query<{ relname: string }>(
    `SELECT relname FROM pg_class
     WHERE relnamespace = to_regnamespace($1) AND relkind IN ('r', 'p')
       AND NOT relispartition`,
    [schema],
  )
  return new Set(rows.map(row => row.relname))
}

test('首次初始化和重新打开均只在对应数据库建表并复用外部池', async () => {
  const { appPool, observabilityPool, schema, createStore, close } =
    createIsolatedStorage()
  try {
    for (let i = 0; i < 2; i++) {
      const store = createStore()
      try {
        await store.init()
        await store.init()
        for (const pool of [appPool, observabilityPool]) {
          assert.ok(pool.totalCount > 0)
          assert.equal(pool.idleCount, pool.totalCount)
        }
      } finally {
        await store.close()
      }
      const app = await tables(appPool, schema)
      const obs = await tables(observabilityPool, schema)
      assert.deepEqual(
        obs,
        new Set([
          'mastra_span_events',
          'mastra_metric_events',
          'mastra_log_events',
          'mastra_score_events',
          'mastra_feedback_events',
          'mastra_observability_discovery',
        ]),
      )
      for (const name of [
        'mastra_threads',
        'mastra_messages',
        'mastra_resources',
        'mastra_workflow_snapshot',
      ]) {
        assert.ok(app.has(name), name)
      }
      for (const name of [...obs, 'mastra_ai_spans', 'mastra_traces']) {
        assert.ok(!app.has(name), name)
      }
    }
  } finally {
    await close()
  }
  assert.equal(appPool.totalCount, 0)
  assert.equal(observabilityPool.totalCount, 0)
})

test('并发查询受应用池 10 和观测池 5 的上限约束', async () => {
  const { appPool, observabilityPool, close } = createIsolatedStorage()
  try {
    for (const [pool, max] of [
      [appPool, 10],
      [observabilityPool, 5],
    ] as const) {
      assert.equal(pool.options.max, max)
      const clients = []
      try {
        for (let i = 0; i < max; i++) clients.push(await pool.connect())
        const queued = pool.query('SELECT 1')
        assert.equal(pool.waitingCount, 1)
        clients.pop()?.release()
        await queued
        assert.equal(pool.totalCount, max)
      } finally {
        for (const client of clients) client.release()
      }
    }
  } finally {
    await close()
  }
})
