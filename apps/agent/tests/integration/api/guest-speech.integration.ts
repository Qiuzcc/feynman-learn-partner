import test from 'node:test'
import assert from 'node:assert/strict'
import { once, on } from 'node:events'
import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'
import { guestSession } from '../../helpers/guest'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { readPublicServices } from '../../../src/config/public-services'
import { startBackend } from '../../../src/api/server'
import { sessionsFor } from '../../../src/services/retelling/sessions'
import { documentsFor } from '../../../src/services/document/documents'
async function setup(t: test.TestContext, reject = false) {
  const pools = await prepareIdentityDatabase()
  const baseURL = 'http://127.0.0.1:4298'
  const options = {
    pools,
    baseURL,
    origins: [baseURL],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    observabilityEnabled: false,
  }
  const publicServices = readPublicServices({
    BACKEND_PUBLIC_SPEECH_PROVIDER: 'volcengine',
    BACKEND_PUBLIC_SPEECH_API_KEY: 'fake',
    BACKEND_PUBLIC_SPEECH_USER_DAILY_SECONDS: '1',
  })
  let finished = 0
  const server = await startBackend({
    ...options,
    publicServices,
    openSpeech(_, emit) {
      if (reject) setTimeout(() => emit({ type: 'error', code: 'auth' }), 80)
      else queueMicrotask(() => emit({ type: 'ready' }))
      return {
        send() {},
        abort() {},
        async finish() {
          finished++
          emit({ type: 'final', text: '最后一句', key: 'last' })
          emit({ type: 'done' })
        },
      }
    },
  })
  const g = await guestSession(options)
  const owner = { userId: g.id, resourceId: g.id, kind: 'anonymous' as const }
  const doc = await documentsFor(owner, pools.db).importMarkdown({
    fileName: 'test.md',
    content: 'hello',
  })
  const sessions = sessionsFor(owner, pools.db)
  const { id, revision } = await sessions.create({
    documentId: doc.id,
    mode: 'closed',
  })
  const ws = new WebSocket(
    baseURL.replace('http', 'ws') + '/retellings/' + id + '/stream',
    { origin: baseURL, headers: { cookie: g.cookie } },
  )
  t.after(async () => {
    ws.terminate()
    await server.close()
    await pools.appPool.query('delete from auth."user" where id=$1', [g.id])
    await pools.close()
  })
  await once(ws, 'open')
  const events = on(ws, 'message', {
    signal: AbortSignal.timeout(5000),
    close: ['close'],
  })
  ws.send(
    JSON.stringify({
      type: 'start',
      action: 'new',
      revision,
      expectedUserId: g.id,
    }),
  )
  const next = async () => {
    const event = await events.next()
    assert.ok(!event.done)
    return JSON.parse(event.value[0].toString())
  }
  return { ws, next, finished: () => finished, pools, id: g.id }
}
test('语音握手鉴权失败释放预占并返回公共服务错误', async t => {
  const { next, pools, id } = await setup(t, true)
  const event = await next()
  const result = await pools.appPool.query(
    "select used,reserved from app.public_usage_daily where subject=$1 and service='speech'",
    [id],
  )
  assert.deepEqual(
    { code: event.code, ...result.rows[0] },
    { code: 'public_service_unavailable', used: 0, reserved: 0 },
  )
})
test('语音余量耗尽只封存一次，保存上游终态前尾句', async t => {
  const { next, ws, finished } = await setup(t)
  assert.equal((await next()).type, 'ready')
  ws.send(Buffer.alloc(3200))
  assert.equal((await next()).type, 'confirmed')
  const stopped = await next()
  assert.equal(stopped.reason, 'public_quota_exhausted')
  assert.equal(stopped.session.segments[0].text, '最后一句')
  assert.equal(finished(), 1)
})
