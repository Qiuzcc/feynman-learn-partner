import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Pool, type QueryResult } from 'pg'
import { createStudioService, createValidationService } from './service'
import { createValidationStorage } from './storage'

const signals = [
  ['mastra_span_events', 'endedAt'],
  ['mastra_metric_events', 'timestamp'],
  ['mastra_log_events', 'timestamp'],
] as const

function fixture(t: TestContext) {
  const db = createValidationStorage()
  const observabilityPool = new Pool(db.observabilityPool.options)
  const store = db.createStore(observabilityPool)
  let service: ReturnType<typeof createValidationService> | undefined
  function start() {
    service = createValidationService(store)
    return service
  }
  t.after(async () => { await service?.observability.shutdown() })
  t.after(() => store.close())
  t.after(async () => { if (!observabilityPool.ended) await observabilityPool.end() })
  t.after(db.close)
  async function business(id: string) {
    const memory = await store.getStore('memory')
    assert.ok(memory)
    const now = new Date()
    await memory.saveThread({ thread: { id, resourceId: 'student', title: id, createdAt: now, updatedAt: now } })
    const read = async () => assert.equal((await memory.getThreadById({ threadId: id }))?.title, id)
    await read()
    return read
  }
  async function noFallback() {
    for (const [table] of signals) {
      const result = await db.appPool.query('SELECT to_regclass($1) AS relation', [`${db.schema}.${table}`])
      assert.equal(result.rows[0].relation, null, table)
    }
  }
  async function studio(timeoutMs?: number, onReady?: () => () => Promise<void>) {
    const result = await createStudioService(store, timeoutMs, onReady)
    service = result
    return result
  }
  return { schema: db.schema, observabilityPool, store, business, noFallback, start, studio }
}

test('BLOCKER：三信号过滤结构化 password，但 Trace 仍保存请求正文中的模拟口令', async t => {
  const { store, observabilityPool, schema, start } = fixture(t)
  await store.init()
  const { mastra, observability } = start()
  const marker = 'synthetic-private-9472'
  const metadata = { password: 'synthetic-structured-3821', control: 'visible-control-2051' }
  const result = await mastra.getAgent('pgValidation').generate(`password=${marker}`, {
    tracingOptions: { metadata },
  })
  assert.ok(result.traceId)
  await observability.flush()
  const exposed = []
  for (const [table] of signals) {
    const events: QueryResult = await observabilityPool.query(
      `SELECT * FROM "${schema}"."${table}" WHERE "traceId" = $1`, [result.traceId],
    )
    const payload = JSON.stringify(events.rows)
    assert.ok(payload.includes(metadata.control), table)
    assert.ok(!payload.includes(metadata.password), table)
    if (payload.includes(marker)) exposed.push(table)
  }
  assert.deepEqual(exposed, ['mastra_span_events'])
})

test('临时 schema 清理独立执行并汇总双库失败', async t => {
  const db = createValidationStorage()
  const appError = new Error('app cleanup failed')
  const obsError = new Error('observability cleanup failed')
  t.mock.method(db.appPool, 'query', async () => { throw appError })
  t.mock.method(db.observabilityPool, 'query', async () => { throw obsError })
  await assert.rejects(db.close(), (error: unknown) => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors, [appError, obsError])
    return true
  })
  assert.ok(db.appPool.ended && db.observabilityPool.ended)
})

test('30 天原生 prune 仅删除整分区，跨界分区由外部 SQL 补清且保留业务', async t => {
  const { store, observabilityPool, schema, business, start } = fixture(t)
  await store.init()
  const read = await business('retained')
  const { mastra, observability } = start()
  const agent = mastra.getAgent('pgValidation')
  const ids = []
  for (const input of ['expired', 'boundary-expired', 'boundary-retained', 'recent']) {
    const result = await agent.generate(input)
    assert.ok(result.traceId)
    ids.push(result.traceId)
  }
  await observability.flush()
  const now = Date.now()
  const hour = 3600000
  const cutoff = now - 30 * 24 * hour
  const at = (hours: number) => new Date(cutoff + hours * hour).toISOString()
  for (const [table, time] of signals) {
    const parent = `"${schema}"."${table}"`
    for (const [index, center] of [-48, 0].entries()) {
      await observabilityPool.query(
        `CREATE TABLE "${schema}"."${table}_old${index}" PARTITION OF ${parent}
         FOR VALUES FROM ('${at(center - 12)}') TO ('${at(center + 12)}')`,
      )
    }
    for (const [index, offset] of [-48, -6, 6].entries()) {
      const update: QueryResult = await observabilityPool.query(
        // 同一 span 可能有多条不同时间的记录。整体平移，保留复合主键中的时间差。
        `UPDATE ${parent} SET "${time}" = "${time}" + ($1::timestamptz - $3::timestamptz)
         WHERE "traceId" = $2`,
        [at(offset), ids[index], new Date(now).toISOString()],
      )
      assert.ok(update.rowCount, table)
    }
  }
  const obs = await store.getStore('observability')
  assert.ok(obs)
  const policy = { maxAge: '30d' } as const
  const clock = t.mock.method(Date, 'now', () => now)
  try {
    await obs.prune({ spans: policy, metrics: policy, logs: policy })
  } finally {
    clock.mock.restore()
  }
  for (const [table, time] of signals) {
    const parent = `"${schema}"."${table}"`
    async function remaining() {
      const { rows } = await observabilityPool.query(`SELECT DISTINCT "traceId" FROM ${parent}`)
      return new Set(rows.map(row => row.traceId))
    }
    assert.deepEqual(await remaining(), new Set(ids.slice(1)), table)
    const boundary = await observabilityPool.query(`SELECT DISTINCT "traceId" FROM "${schema}"."${table}_old1"`)
    assert.deepEqual(new Set(boundary.rows.map(row => row.traceId)), new Set([ids[1], ids[2]]), table)
    await observabilityPool.query(`DELETE FROM ${parent} WHERE "${time}" < $1`, [at(0)])
    assert.deepEqual(await remaining(), new Set(ids.slice(2)), table)
  }
  await read()
})

test('BLOCKER：观测池不可用阻断 VNext init，捕获失败后可单独读写 memory', async t => {
  const { store, observabilityPool, business, noFallback } = fixture(t)
  await observabilityPool.end()
  await assert.rejects(store.init(), { id: 'MASTRA_STORAGE_PG_VNEXT_INIT_FAILED', message: /pool after calling end/i })
  await business('startup')
  await noFallback()
})

for (const fault of ['不可用', '超时'] as const) {
  test(`Studio 观测初始化${fault}仍可生成回复和读写 memory，且不回写业务库`, { timeout: 10000 }, async t => {
    const { store, business, noFallback, studio, schema, observabilityPool } = fixture(t)
    const domain = store.stores.observability
    assert.ok(domain)
    const alerts: string[] = []
    t.mock.method(console, 'warn', (_: unknown, state: string) => alerts.push(state))
    const init = t.mock.method(domain, 'init', async () => {
      if (fault === '不可用') throw new Error('offline')
      await new Promise(resolve => setTimeout(resolve, 900))
    })
    const { mastra, observability, isReady } = await studio(200)
    assert.ok(observability)
    assert.equal(isReady(), false)
    const agent = mastra.getAgent('pgValidation')
    const lost = await agent.generate('offline')
    assert.equal(lost.text, 'pong')
    await business('degraded')
    await new Promise(resolve => setTimeout(resolve, 350))
    if (fault === '超时') assert.equal(init.mock.callCount(), 1)
    else assert.ok(init.mock.callCount() >= 2)
    init.mock.restore()
    await waitReady(isReady)
    assert.deepEqual(alerts, ['down', 'recovered'])
    const result = await agent.generate('online')
    await observability.flush()
    for (const [table] of signals) {
      const { rows } = await observabilityPool.query(`SELECT DISTINCT "traceId" FROM "${schema}"."${table}"`)
      assert.deepEqual(rows, [{ traceId: result.traceId }], table)
    }
    await noFallback()
  })
}

async function waitReady(isReady: () => boolean) {
  for (let i = 0; i < 100 && !isReady(); i++) await new Promise(resolve => setTimeout(resolve, 50))
  assert.ok(isReady())
}

test('Studio 运行中写失败只告警一次，恢复后三信号继续写入', async t => {
  const { store, studio, business, noFallback, schema, observabilityPool } = fixture(t)
  const alerts: string[] = []
  t.mock.method(console, 'warn', (_: unknown, state: string) => alerts.push(state))
  let active = 0
  const { mastra, observability, isReady } = await studio(undefined, () => {
    active++
    return async () => { active-- }
  })
  assert.equal(active, 1)
  const fault = t.mock.method(observabilityPool, 'query', async () => { throw new Error('offline') })
  const agent = mastra.getAgent('pgValidation')
  assert.equal((await agent.generate('offline')).text, 'pong')
  await observability.flush()
  assert.equal(isReady(), false)
  assert.equal(active, 0)
  await business('during')
  fault.mock.restore()
  await waitReady(isReady)
  assert.equal(active, 1)
  const result = await agent.generate('online')
  await observability.flush()
  assert.deepEqual(alerts, ['down', 'recovered'])
  for (const [table] of signals) {
    const { rows } = await observabilityPool.query(`SELECT DISTINCT "traceId" FROM "${schema}"."${table}"`)
    assert.deepEqual(rows, [{ traceId: result.traceId }], table)
  }
  await noFallback()
  await observability.shutdown()
  assert.equal(active, 0)
  assert.equal(observabilityPool.listenerCount('error'), 0)
})

test('Studio 业务初始化失败必须抛出', async t => {
  const { store } = fixture(t)
  assert.ok(store.stores.memory)
  t.mock.method(store.stores.memory, 'init', async () => { throw new Error('memory unavailable') })
  await assert.rejects(createStudioService(store), /memory unavailable/)
})

test('运行中断连不阻断业务，flush 不拒绝但三信号均记录导出错误', async t => {
  const { store, observabilityPool, business, noFallback, start } = fixture(t)
  const errors = new Set<string>()
  function capture(_: unknown, details?: { signal: string, error: string }) {
    if (details && /pool after calling end/i.test(details.error)) errors.add(details.signal)
  }
  t.mock.method(console, 'warn', capture)
  t.mock.method(console, 'error', capture)
  await store.init()
  const { mastra, observability } = start()
  const read = await business('before')
  const agent = mastra.getAgent('pgValidation')
  const online = await agent.generate('online')
  await observability.flush()
  const obs = await store.getStore('observability')
  assert.ok(obs && online.traceId && await obs.getTrace({ traceId: online.traceId }))
  assert.equal(errors.size, 0)
  await observabilityPool.end()
  assert.equal((await agent.generate('offline')).text, 'pong')
  await read()
  await business('after')
  await observability.flush()
  assert.deepEqual(errors, new Set(['log', 'metric', 'tracing']))
  await noFallback()
})
