import assert from 'node:assert/strict'
import { once } from 'node:events'
import { connect, createServer, type Socket } from 'node:net'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { Pool, type QueryResult } from 'pg'
import { cleanCapacity } from '../../../src/observability/capacity'
import { createTestMastra } from '../../helpers/observability'
import { createIsolatedStorage } from '../../helpers/isolated-storage'

test(
  '仅观测 TCP 启动超时、运行断连与静默丢包后自动恢复',
  { timeout: 30000 },
  async t => {
    const db = createIsolatedStorage()
    const sockets = new Set<Socket>()
    let silent = true
    const proxy = createServer(socket => {
      sockets.add(socket)
      socket.on('error', () => socket.destroy())
      socket.once('close', () => sockets.delete(socket))
      if (silent) return socket.resume()
      const upstream = connect(5433, '127.0.0.1')
      upstream.on('error', () => socket.destroy())
      upstream.once('close', () => socket.destroy())
      socket.once('close', () => upstream.destroy())
      socket.pipe(upstream).pipe(socket)
    })
    proxy.listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    const address = proxy.address()
    assert.ok(address && typeof address !== 'string')
    const url = new URL(db.observabilityPool.options.connectionString!)
    url.port = String(address.port)
    const pool = new Pool({ connectionString: url.href, max: 5 })
    const store = db.createStore(pool)
    const alerts: string[] = []
    t.mock.method(console, 'warn', (_: unknown, state: string) =>
      alerts.push(state),
    )
    let service: Awaited<ReturnType<typeof createTestMastra>> | undefined
    t.after(async () => {
      proxy.close()
      for (const socket of sockets) socket.destroy()
      await service?.observability.shutdown()
      await store.close()
      await pool.end()
      await db.close()
    })
    const started = Date.now()
    service = await createTestMastra(store, 1000)
    assert.ok(Date.now() - started < 4000)
    const { mastra, observability, isReady } = service
    const agent = mastra.getAgent('pgValidation')
    const memory = await store.getStore('memory')
    assert.ok(memory)
    for (const fault of ['startup', 'disconnect', 'timeout']) {
      if (fault === 'disconnect') for (const socket of sockets) socket.destroy()
      if (fault === 'timeout') for (const socket of sockets) socket.unpipe()
      assert.equal((await agent.generate(fault)).text, 'pong')
      await observability.flush()
      assert.equal(isReady(), false)
      const now = new Date()
      await memory.saveThread({
        thread: {
          id: fault,
          resourceId: 'student',
          title: fault,
          createdAt: now,
          updatedAt: now,
        },
      })
      assert.equal(
        (await memory.getThreadById({ threadId: fault }))?.title,
        fault,
      )
      silent = false
      for (let i = 0; i < 120 && !isReady(); i++) await delay(50)
      assert.ok(isReady(), fault)
      const result = await agent.generate('recovered')
      assert.ok(result.traceId)
      await observability.flush()
      for (const signal of ['span', 'metric', 'log']) {
        const table = `mastra_${signal}_events`
        const events: QueryResult = await db.observabilityPool.query(
          `SELECT 1 FROM "${db.schema}".${table} WHERE "traceId"=$1`,
          [result.traceId],
        )
        assert.ok(events.rowCount, signal)
        const app = await db.appPool.query(
          'SELECT to_regclass($1) AS relation',
          [`${db.schema}.${table}`],
        )
        assert.equal(app.rows[0].relation, null)
      }
    }
    for (const socket of sockets) socket.unpipe()
    const before = pool.totalCount
    await assert.rejects(cleanCapacity({ schema: db.schema, pool }))
    assert.ok(pool.totalCount < before, '清理超时连接不得归还池中复用')
    assert.deepEqual(alerts, [
      'down',
      'recovered',
      'down',
      'recovered',
      'down',
      'recovered',
    ])
  },
)
