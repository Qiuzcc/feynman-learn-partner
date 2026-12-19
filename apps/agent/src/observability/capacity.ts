import { escapeIdentifier, type Pool, type PoolClient } from 'pg'
import { z } from 'zod'

const signals = [
  'mastra_span_events',
  'mastra_metric_events',
  'mastra_log_events',
]
type Database = { schema: string; pool: Pool }

export function capacityConfig(env: NodeJS.ProcessEnv = process.env) {
  const config = z
    .object({
      OBSERVABILITY_MAX_SIZE_GB: z.coerce
        .number()
        .min(1 / 2 ** 30)
        .default(10),
      OBSERVABILITY_CLEANUP_TARGET_RATIO: z.coerce
        .number()
        .positive()
        .lt(1)
        .default(0.8),
      OBSERVABILITY_CLEANUP_INTERVAL_MS: z.coerce
        .number()
        .int()
        .positive()
        .max(2147483647)
        .default(300000),
    })
    .parse(env)
  const high = Math.floor(config.OBSERVABILITY_MAX_SIZE_GB * 2 ** 30)
  return {
    high,
    target: Math.floor(high * config.OBSERVABILITY_CLEANUP_TARGET_RATIO),
    interval: config.OBSERVABILITY_CLEANUP_INTERVAL_MS,
  }
}

async function inventory(client: PoolClient, schema: string) {
  // 分区父表无物理存储；每个叶子只计一次，包含索引、TOAST 和辅助文件。
  const { rows } = await client.query<{
    name: string
    bytes: number
    closed: boolean
  }>(
    `
    WITH leaves AS (
      SELECT c.oid, format('%I.%I', n.nspname, c.relname) AS name,
        nullif(split_part(pg_get_expr(c.relpartbound, c.oid), chr(39), 4), '')::timestamptz AS upper_bound
      FROM pg_class p CROSS JOIN LATERAL pg_partition_tree(p.oid) t
      JOIN pg_class c ON c.oid=t.relid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE p.relnamespace=to_regnamespace($1) AND p.relname=ANY($2) AND t.isleaf
    ) SELECT name, pg_total_relation_size(oid)::float8 AS bytes, upper_bound <= now() AS closed
      FROM leaves ORDER BY upper_bound, name`,
    [escapeIdentifier(schema), signals],
  )
  return { rows, bytes: rows.reduce((sum, row) => sum + row.bytes, 0) }
}

async function trim(
  client: PoolClient,
  schema: string,
  { high, target }: ReturnType<typeof capacityConfig>,
) {
  const lock = await client.query(
    'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS acquired',
    [schema],
  )
  if (!lock.rows[0].acquired) return { status: 'locked' }
  if ((await inventory(client, schema)).bytes <= high)
    return { status: 'within' }

  // 冻结写入后重新读取候选，避免检查与 DROP 之间新增活动关联。
  const parents = signals.map(name => `${escapeIdentifier(schema)}.${name}`)
  await client.query(`LOCK TABLE ${parents.join(', ')} IN SHARE MODE NOWAIT`)
  const snapshot = await inventory(client, schema)
  let bytes = snapshot.bytes
  if (bytes <= high) return { status: 'within', bytes }
  // UNION 对已访问的关联去重并终止环路，仅将受保护的分区名返回应用。
  const events = parents.map(
    parent => `SELECT tableoid, "traceId", "runId", "spanId" FROM ${parent}`,
  )
  // 避免为大量分区的递归计划即时编译，延长写锁持有时间。
  await client.query('SET LOCAL jit = off')
  const active = await client.query<{ name: string }>(`
    WITH RECURSIVE linked AS (
      SELECT s.tableoid, s."traceId", s."runId", s."spanId" FROM ${parents[0]} s
      WHERE s."isPending" AND NOT EXISTS (
        SELECT 1 FROM ${parents[0]} done WHERE done."traceId"=s."traceId" AND done."spanId"=s."spanId"
          AND NOT done."isPending" AND done."endedAt" > s."endedAt"
      )
      UNION
      SELECT e.* FROM linked l JOIN (${events.join(' UNION ALL ')}) e
        ON e."traceId"=l."traceId" OR e."runId"=l."runId" OR e."spanId"=l."spanId"
    ) SELECT DISTINCT format('%I.%I', n.nspname, c.relname) AS name
      FROM linked l JOIN pg_class c ON c.oid=l.tableoid JOIN pg_namespace n ON n.oid=c.relnamespace`)
  const protectedParts = new Set(active.rows.map(row => row.name))
  for (const part of snapshot.rows) {
    if (!part.closed || !part.bytes || protectedParts.has(part.name)) continue
    await client.query(`DROP TABLE ${part.name}`)
    const next = (await inventory(client, schema)).bytes
    if (next >= bytes) break
    bytes = next
    if (bytes <= target) return { status: 'cleaned', bytes }
  }
  console.warn('观测容量无法安全降至目标，已停止清理', { bytes, target })
  return { status: 'stalled', bytes }
}

export async function cleanCapacity(
  { pool, schema }: Database,
  config = capacityConfig(),
) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`SET LOCAL lock_timeout = '500ms'`)
    const result = await trim(client, schema, config)
    await client.query('COMMIT')
    client.release()
    return result
  } catch (error) {
    // 断开连接让 PostgreSQL 回滚，避免复用事务状态未知的连接。
    client.release(true)
    throw error
  }
}

export function startCapacityCleanup(db: Database, config = capacityConfig()) {
  let running: Promise<void> | undefined
  const timer = setInterval(() => {
    if (running) return
    running = cleanCapacity(db, config)
      .then(
        () => {},
        () => {
          console.warn('观测容量检查失败，将在下一周期重试')
        },
      )
      .finally(() => {
        running = undefined
      })
  }, config.interval)
  timer.unref()
  return async () => {
    clearInterval(timer)
    await running
  }
}
