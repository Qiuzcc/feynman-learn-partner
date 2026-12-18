import assert from 'node:assert/strict'
import test from 'node:test'
import { MastraServer } from '@mastra/hono'
import { Hono } from 'hono'
import { createLocalStudio } from '../../../dev/studio-local/service'
import { createStudioService } from '../../../dev/studio/service'
import { createIsolatedStorage } from '../../../dev/studio/storage'

test('本地 Studio 可以查看后端写入的三类观测数据，不能删除记录或访问业务会话', async t => {
  const db = createIsolatedStorage()
  const writer = db.createStore()
  t.after(db.close)
  const backend = await createStudioService(writer)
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

  const mastra = createLocalStudio(db.observabilityPool, db.schema)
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
