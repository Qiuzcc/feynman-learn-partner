import assert from 'node:assert/strict'
import test from 'node:test'
import { MastraServer } from '@mastra/hono'
import { Hono } from 'hono'
import { createLocalStudio } from '../../../dev/studio-local/service'
import { createTestMastra } from '../../helpers/observability'
import { createIsolatedStorage } from '../../helpers/isolated-storage'

test('本地 Studio 可以查看后端写入的三类观测数据，不能删除记录或访问业务会话', async t => {
  const db = createIsolatedStorage()
  const writer = db.createStore()
  t.after(db.close)
  const backend = await createTestMastra(writer)
  assert.ok(backend.observability)
  const { traceId } = await backend.mastra
    .getAgent('pgValidation')
    .generate('ping')
  assert.ok(traceId)
  await backend.observability.shutdown()
  const memory = await writer.getStore('memory')
  assert.ok(memory)
  const now = new Date()
  await memory.saveThread({
    thread: {
      id: 'private',
      resourceId: 'owner',
      title: 'private',
      createdAt: now,
      updatedAt: now,
    },
  })

  const mastra = createLocalStudio('obs', db.observabilityPool, db.schema)
  t.after(() => mastra.shutdown())
  const app = new Hono()
  await new MastraServer({ app, mastra }).init()
  const request = (path: string, init?: RequestInit) =>
    app.request('http://127.0.0.1:4198/api/observability/' + path, init)
  const post = (path: string, body: object) =>
    request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:4198',
      },
      body: JSON.stringify(body),
    })
  const crossOrigin = await request('traces', {
    headers: { origin: 'https://example.com' },
  })
  assert.equal(crossOrigin.status, 403)
  const query = await post('traces/query', {
    timeRange: {
      from: new Date(now.getTime() - 60_000).toISOString(),
      to: now.toISOString(),
    },
  })
  assert.equal(query.status, 200)
  assert.ok((await query.text()).includes(traceId))
  const deletion = await post('traces/delete', { traceIds: [traceId] })
  assert.equal(deletion.status, 405)
  const trace = await request('traces/' + traceId)
  assert.equal(trace.status, 200)
  assert.ok(
    (await trace.json()).spans.some(
      (span: { traceId: string }) => span.traceId === traceId,
    ),
  )
  for (const kind of ['metrics', 'logs']) {
    const response = await request(kind)
    assert.equal(response.status, 200)
    const events = (await response.json())[kind]
    assert.ok(
      events.some((event: { traceId: string }) => event.traceId === traceId),
    )
  }
  const studioMemory = await mastra.getStorage()?.getStore('memory')
  assert.ok(studioMemory)
  assert.equal(await studioMemory.getThreadById({ threadId: 'private' }), null)
})

test('业务 Studio 能按界面默认筛选读取用户会话和消息，拒绝写入及跨域访问', async t => {
  const db = createIsolatedStorage()
  t.after(db.close)
  const writer = db.createStore()
  await writer.init()
  const memory = await writer.getStore('memory')
  assert.ok(memory)
  const now = new Date()
  await memory.saveThread({
    thread: {
      id: 'thread',
      resourceId: 'owner',
      title: 'example',
      createdAt: now,
      updatedAt: now,
    },
  })
  await memory.saveMessages({
    messages: [
      {
        id: 'message',
        threadId: 'thread',
        resourceId: 'owner',
        role: 'user',
        createdAt: now,
        content: { format: 2, parts: [{ type: 'text', text: 'hello' }] },
      },
    ],
  })
  const mastra = createLocalStudio('app', db.appPool, db.schema)
  t.after(() => mastra.shutdown())
  const app = new Hono()
  await new MastraServer({ app, mastra }).init()
  const origin = 'http://127.0.0.1:4199'
  const request = (path: string, method = 'GET', source = origin) =>
    app.request(origin + '/api/' + path, {
      method,
      headers: { origin: source },
    })
  const list =
    'memory/threads?agentId=personalAssistant&resourceId=personalAssistant'
  const threads = await request(list)
  assert.equal(threads.status, 200)
  assert.equal((await threads.json()).threads[0].id, 'thread')
  const other = await request(
    'memory/threads?agentId=personalAssistant&resourceId=other',
  )
  assert.deepEqual((await other.json()).threads, [])
  const messages = await request(
    'memory/threads/thread/messages?agentId=personalAssistant',
  )
  assert.equal(messages.status, 200)
  assert.equal((await messages.json()).messages[0].id, 'message')
  assert.equal(
    (await request(list, 'GET', 'http://127.0.0.1:4198')).status,
    403,
  )
  assert.equal((await request('memory/threads/thread', 'DELETE')).status, 405)
  assert.equal(
    (await request('agents/personalAssistant/generate', 'POST')).status,
    405,
  )
  assert.equal(
    (await request('observability/traces/query', 'POST')).status,
    405,
  )
})

test('CLI 显式初始化 Studio 时不会创建数据库表', async t => {
  const db = createIsolatedStorage()
  t.after(db.close)
  for (const target of ['app', 'obs'] as const) {
    const pool = target === 'app' ? db.appPool : db.observabilityPool
    const mastra = createLocalStudio(target, pool, db.schema)
    t.after(() => mastra.shutdown())
    const storage = mastra.getStorage()
    assert.ok(storage)
    await storage.init()
    const result = await pool.query('SELECT to_regnamespace($1) AS schema', [
      db.schema,
    ])
    assert.equal(result.rows[0].schema, null)
  }
})
