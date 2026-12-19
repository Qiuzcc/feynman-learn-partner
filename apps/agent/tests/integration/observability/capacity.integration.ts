import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { QueryResult } from 'pg'
import { createIsolatedStorage } from '../../helpers/isolated-storage'
import { createTestMastra } from '../../helpers/observability'
import {
  capacityConfig,
  cleanCapacity,
  startCapacityCleanup,
} from '../../../src/observability/capacity'

const tables = [
  'mastra_span_events',
  'mastra_metric_events',
  'mastra_log_events',
]

async function fixture(t: TestContext) {
  const db = createIsolatedStorage()
  const { schema, observabilityPool: pool } = db
  const store = db.createStore()
  t.after(() => store.close())
  t.after(db.close)
  const { mastra, observability } = await createTestMastra(store)
  assert.ok(observability)
  t.after(() => observability.shutdown())
  for (const year of [2000, 2001]) {
    const { traceId } = await mastra
      .getAgent('pgValidation')
      .generate(String(year))
    assert.ok(traceId)
    await observability.flush()
    for (const table of tables) {
      const parent = `"${schema}".${table}`
      await pool.query(`CREATE TABLE ${parent}_${year} PARTITION OF ${parent}
        FOR VALUES FROM ('${year}-01-01') TO ('${year + 1}-01-01')`)
      const time = table === 'mastra_span_events' ? 'endedAt' : 'timestamp'
      const moved: QueryResult = await pool.query(
        `UPDATE ${parent}
        SET "${time}" = '${year}-02-01'::timestamptz + ("${time}" - CURRENT_TIMESTAMP)
        WHERE "traceId" = $1`,
        [traceId],
      )
      assert.ok(moved.rowCount)
    }
  }
  await pool.query(`UPDATE "${schema}".mastra_log_events_2000 SET message =
    (SELECT string_agg(md5(i::text), '') FROM generate_series(1,5000) i)`)
  // 同一跨度可先写 pending，再追加完成版本，不能永久保护历史状态。
  const spans = `"${schema}".mastra_span_events_2001`
  await pool.query(`INSERT INTO ${spans} SELECT (jsonb_populate_record(NULL::${spans},
    to_jsonb(s) || jsonb_build_object('isPending', true, 'endedAt', s."endedAt" - interval '1 day'))).*
    FROM ${spans} s WHERE "parentSpanId" IS NULL AND NOT "isPending" LIMIT 1`)
  async function sizes() {
    const { rows } = await pool.query(
      `SELECT c.relname, pg_total_relation_size(c.oid)::int AS bytes
      FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid JOIN pg_class p ON p.oid=i.inhparent
      WHERE p.relnamespace=$1::regnamespace AND p.relname=ANY($2)`,
      [schema, tables],
    )
    return rows as { relname: string; bytes: number }[]
  }
  return { pool, schema, sizes }
}

test('三信号共享物理容量，等于上限不删，超过后只清最旧分区直到低水位', async t => {
  const db = await fixture(t)
  const rows = await db.sizes()
  const total = rows.reduce((sum, row) => sum + row.bytes, 0)
  const target = rows
    .filter(row => !row.relname.endsWith('_2000'))
    .reduce((sum, row) => sum + row.bytes, 0)
  const config = capacityConfig({
    OBSERVABILITY_MAX_SIZE_GB: String(total / 2 ** 30),
  })
  assert.equal((await cleanCapacity(db, config)).status, 'within')
  assert.deepEqual(new Set(await db.sizes()), new Set(rows))
  const high = total - 1
  const result = await cleanCapacity(
    db,
    capacityConfig({
      OBSERVABILITY_MAX_SIZE_GB: String(high / 2 ** 30),
      OBSERVABILITY_CLEANUP_TARGET_RATIO: String((target + 0.5) / high),
    }),
  )
  assert.equal(result.status, 'cleaned')
  assert.equal(result.bytes, target)
  assert.deepEqual(
    new Set(await db.sizes()),
    new Set(rows.filter(row => !row.relname.endsWith('_2000'))),
  )
})

test('活动跨度经 trace → log → run → metric → span 传递保护，追加完成版本后释放', async t => {
  const db = await fixture(t)
  const { pool, schema } = db
  const spans = `"${schema}".mastra_span_events_2000`
  await pool.query(
    `UPDATE ${spans} SET "isPending"=true WHERE "parentSpanId" IS NULL`,
  )
  await pool.query(
    `UPDATE "${schema}".mastra_log_events_2000 SET "runId"='bridge-run', "spanId"=NULL`,
  )
  await pool.query(`UPDATE "${schema}".mastra_metric_events_2001
    SET "traceId"=NULL, "runId"='bridge-run', "spanId"='bridge-span'`)
  await pool.query(`UPDATE "${schema}".mastra_log_events_2001
    SET "traceId"=NULL, "runId"=NULL, "spanId"='bridge-span'`)
  const config = capacityConfig({ OBSERVABILITY_MAX_SIZE_GB: '0.000001' })
  const remaining = async () =>
    (await db.sizes())
      .map(row => row.relname)
      .filter(name => /_200[01]$/.test(name))
      .sort()
  t.mock.method(console, 'warn', () => {})
  await cleanCapacity(db, config)
  assert.deepEqual(
    await remaining(),
    [
      ...tables.map(name => `${name}_2000`),
      'mastra_metric_events_2001',
      'mastra_log_events_2001',
    ].sort(),
  )
  await pool.query(`INSERT INTO ${spans} SELECT (jsonb_populate_record(NULL::${spans},
    to_jsonb(s) || jsonb_build_object('isPending', false, 'endedAt', s."endedAt" + interval '1 day'))).*
    FROM ${spans} s WHERE "parentSpanId" IS NULL`)
  await cleanCapacity(db, config)
  assert.deepEqual(await remaining(), [])
})

test('跨连接互斥；定时清理保护 pending 及跨分区关联，无进展告警并可停止', async t => {
  const db = await fixture(t)
  const { pool, schema } = db
  await pool.query(
    `UPDATE "${schema}".mastra_span_events_2000 SET "isPending"=true WHERE "parentSpanId" IS NULL`,
  )
  await pool.query(`UPDATE "${schema}".mastra_log_events_2001 SET "runId"=NULL, "spanId"=NULL, "traceId"=
    (SELECT "traceId" FROM "${schema}".mastra_span_events_2000 LIMIT 1)`)
  const config = capacityConfig({
    OBSERVABILITY_MAX_SIZE_GB: '0.000001',
    OBSERVABILITY_CLEANUP_INTERVAL_MS: '20',
  })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [schema],
    )
    assert.equal((await cleanCapacity(db, config)).status, 'locked')
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
  const warn = t.mock.method(console, 'warn', () => {})
  const stop = startCapacityCleanup(db, config)
  try {
    await t.waitFor(() => assert.ok(warn.mock.callCount()), { timeout: 3000 })
  } finally {
    await stop()
  }
  const count = warn.mock.callCount()
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal(warn.mock.callCount(), count)
  const remaining = (await db.sizes())
    .map(row => row.relname)
    .filter(name => /_200[01]$/.test(name))
  assert.deepEqual(
    new Set(remaining),
    new Set([...tables.map(name => `${name}_2000`), 'mastra_log_events_2001']),
  )
})
