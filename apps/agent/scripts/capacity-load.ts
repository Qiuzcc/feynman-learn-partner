import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { statfsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { createDatabasePools } from '../src/db/pools'
import { capacityConfig, cleanCapacity } from '../src/observability/capacity'
import { createPostgresStorage } from '../src/mastra/storage/postgres'
import { initStorageWithObservability } from '../src/observability/lifecycle'

const schema = 'load_' + randomUUID().replaceAll('-', '')
const config = capacityConfig({})
const tables = [
  'mastra_span_events',
  'mastra_metric_events',
  'mastra_log_events',
]
const password = () => randomBytes(24).toString('hex')
const env = {
  ...process.env,
  POSTGRES_PASSWORD: password(),
  APP_DB_PASSWORD: password(),
  OBSERVABILITY_DB_PASSWORD: password(),
}
function docker(...args: string[]) {
  return execFileSync('docker', args, { env, encoding: 'utf8' }).trim()
}

// 只能用脚本新建的本机实例，不接受已有数据库地址或卷。
async function run() {
  assert.equal(process.argv[2], '--isolated-10gib')
  const endpoint =
    process.env.DOCKER_HOST ||
    docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
  assert.ok(endpoint.startsWith('unix://'), '仅支持本机 Docker socket')
  const space = statfsSync('.')
  assert.ok(
    space.bavail * space.bsize > 4 * config.high,
    '宿主机空间不足 40 GiB',
  )
  const init = fileURLToPath(
    new URL('../../../docker/postgres/init.sql', import.meta.url),
  )
  const id = docker(
    'run',
    '--pull=never',
    '--rm',
    '-d',
    '-p',
    '127.0.0.1::5432',
    '-e',
    'POSTGRES_PASSWORD',
    '-e',
    'APP_DB_PASSWORD',
    '-e',
    'OBSERVABILITY_DB_PASSWORD',
    '-v',
    init + ':/docker-entrypoint-initdb.d/init.sql:ro',
    'postgres:17',
  )
  assert.match(id, /^[a-f0-9]{64}$/)
  const interrupt = () => {
    docker('stop', id)
    process.exit(1)
  }
  process.once('SIGTERM', interrupt)
  process.once('SIGINT', interrupt)
  try {
    const root = docker('exec', id, 'df', '-Pk', '/var/lib/postgresql/data')
      .split('\n')
      .at(-1)!
    assert.ok(
      Number(root.split(/\s+/)[3]) * 1024 > 4 * config.high,
      '容器空间不足 40 GiB',
    )
    const host = docker('port', id, '5432/tcp')
    assert.match(host, /^127\.0\.0\.1:\d+$/)
    const pools = createDatabasePools({
      DATABASE_URL: `postgresql://feynman_app:${env.APP_DB_PASSWORD}@${host}/feynman_app`,
      OBSERVABILITY_DATABASE_URL: `postgresql://feynman_observability:${env.OBSERVABILITY_DB_PASSWORD}@${host}/feynman_observability`,
    })
    const store = createPostgresStorage(pools, schema)
    try {
      for (let i = 0; ; i++) {
        try {
          await pools.appPool.query('SELECT 1')
          break
        } catch {
          if (i >= 60) throw new Error('临时 PostgreSQL 未就绪')
          await delay(500)
        }
      }
      const lifecycle = await initStorageWithObservability(store)
      try {
        assert.ok(lifecycle.isReady())
        await exercise(pools)
      } finally {
        await lifecycle.stop()
      }
    } finally {
      await store.close()
      await pools.close()
    }
  } finally {
    process.off('SIGTERM', interrupt)
    process.off('SIGINT', interrupt)
    docker('stop', id)
  }
}

async function exercise({
  appPool: app,
  observabilityPool: pool,
}: ReturnType<typeof createDatabasePools>) {
  const db = { pool, schema }
  const q = (sql: string, params: unknown[] = []) => pool.query(sql, params)
  assert.equal(
    (await q('SHOW statement_timeout')).rows[0].statement_timeout,
    '2s',
  )
  console.log(
    'PostgreSQL',
    (await q('SHOW server_version')).rows[0].server_version,
  )
  const names = tables.map(t => schema + '.' + t)
  const [spans, metrics, logs] = names
  for (const name of names) {
    for (const year of [2000, 2001, 2002, 2003]) {
      await q(`CREATE TABLE ${name}_${year} PARTITION OF ${name}
        FOR VALUES FROM ('${year}-01-01') TO ('${year + 1}-01-01')`)
    }
  }
  const size = async () =>
    BigInt(
      (
        await q(
          `SELECT sum(pg_total_relation_size(t.relid))::bigint AS bytes
    FROM pg_class p CROSS JOIN LATERAL pg_partition_tree(p.oid) t
    WHERE p.relnamespace=to_regnamespace($1) AND p.relname=ANY($2) AND t.isleaf`,
          [schema, tables],
        )
      ).rows[0].bytes,
    )
  // 一条活动链经 trace 和 run 跨越三个历史分区，清理前后必须仍可读取。
  await q(`INSERT INTO ${spans} ("traceId","spanId",name,"spanType","isPending","startedAt","endedAt")
    VALUES ('keep','keep-root','keep','agent_run',true,'2001-01-02','2001-01-02'),
           ('hold','root','hold','agent_run',true,'2003-01-02','2003-01-02')`)
  await q(
    `INSERT INTO ${logs} ("logId","timestamp",level,message,"traceId","runId") VALUES ('bridge','2002-01-02','info','keep','keep','linked')`,
  )
  await q(
    `INSERT INTO ${metrics} ("metricId","timestamp",name,value,"runId") VALUES ('keep','2003-01-02','active',1,'linked')`,
  )
  const intact = async () => {
    const { rows } =
      await q(`SELECT count(*)::int AS n FROM ${spans} s JOIN ${logs} l USING ("traceId") JOIN ${metrics} m ON l."runId"=m."runId"
      WHERE s."isPending" AND s."traceId"='keep' AND l."logId"='bridge' AND m."metricId"='keep'`)
    assert.equal(rows[0].n, 1)
  }

  await app.query(
    `CREATE TABLE ${schema}.probe (id integer primary key, n bigint); INSERT INTO ${schema}.probe VALUES (1,0)`,
  )
  async function measure(label: string, operation: () => Promise<void>) {
    let done = false,
      errors = 0
    const times: number[] = []
    const worker = (async () => {
      do {
        const start = performance.now()
        try {
          const result = await app.query(
            `UPDATE ${schema}.probe SET n=n+1 RETURNING n`,
          )
          const read = await app.query(
            `SELECT n FROM ${schema}.probe WHERE id=1`,
          )
          assert.equal(result.rows[0].n, read.rows[0].n)
        } catch {
          errors++
        }
        times.push(performance.now() - start)
        await delay(5)
      } while (!done)
    })()
    const start = performance.now()
    try {
      await operation()
    } finally {
      done = true
      await worker
      times.sort((a, b) => a - b)
      const pct = (p: number) =>
        Number(times[Math.ceil(times.length * p) - 1]!.toFixed(2))
      console.log(label, {
        ms: Math.round(performance.now() - start),
        pairs: times.length,
        errors,
        p95: pct(0.95),
        p99: pct(0.99),
      })
    }
    assert.equal(errors, 0)
  }
  await measure('baseline', async () => delay(3000))
  const payload = randomBytes(96 * 1024).toString('base64')
  await measure('ingest', async () => {
    let bytes = 0n
    for (let batch = 0; bytes <= BigInt(config.high); batch++) {
      assert.ok(batch < 300, '异常增长，停止造数')
      const params = [batch * 128, payload]
      const source = ' FROM generate_series(1,128) AS i'
      await q(
        `INSERT INTO ${spans} ("traceId","spanId",name,"spanType","isPending","startedAt","endedAt",input)
        SELECT CASE WHEN i=1 THEN 'hold' ELSE 'trace-'|| ($1::int+i) END,($1::int+i)::text,'history','agent_run',false,'2000-01-02','2000-01-02',to_jsonb($2::text)` +
          source,
        params,
      )
      await q(
        `INSERT INTO ${metrics} ("metricId","timestamp",name,value,"traceId",metadata)
        SELECT ($1::int+i)::text,'2000-01-02','history',1,CASE WHEN i=1 THEN 'hold' END,jsonb_build_object('body',$2::text)` +
          source,
        params,
      )
      await q(
        `INSERT INTO ${logs} ("logId","timestamp",level,message,"traceId")
        SELECT ($1::int+i)::text,'2000-01-02','info',$2,CASE WHEN i=1 THEN 'hold' END` +
          source,
        params,
      )
      bytes = await size()
      if (batch % 20 === 0) console.log('bytes', String(bytes))
    }
  })
  await intact()
  const before = await size()
  assert.ok(before > BigInt(config.high))
  console.log('before', String(before))
  await measure('protected', async () => {
    const result = await cleanCapacity(db, config)
    assert.equal(result.status, 'stalled')
    assert.ok((await size()) > BigInt(config.high))
  })
  await intact()
  await q(`INSERT INTO ${spans} ("traceId","spanId",name,"spanType","isPending","startedAt","endedAt")
    VALUES ('hold','root','hold','agent_run',false,'2003-01-02','2003-01-03')`)
  await measure('cleanup', async () => {
    const result = await cleanCapacity(db, config)
    assert.equal(result.status, 'cleaned')
  })
  const after = await size()
  console.log('after', String(after))
  assert.ok(after <= BigInt(config.target))
  await intact()
}
await run()
