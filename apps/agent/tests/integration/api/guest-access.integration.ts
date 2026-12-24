import { createTelemetry } from '../../../src/observability/telemetry'
import type { Signal } from '../../../src/observability/operation'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { readPublicServices } from '../../../src/config/public-services'
import { createBackendApp } from '../../../src/api/server'
test('公共状态只读，建号校验来源并复用旧身份，撤配置后仍可访问', async t => {
  const pools = await prepareIdentityDatabase(),
    origin = 'http://127.0.0.1:4191'
  t.after(() => pools.close())
  const publicServices = readPublicServices({
    BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
    BACKEND_PUBLIC_MODEL_API_KEY: 'hidden-secret',
    BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
  })
  const signals: Signal[] = []
  const options = {
    telemetry: createTelemetry(s => signals.push(s)),
    baseURL: origin,
    pools,
    origins: [origin],
    registrationOpen: false,
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    publicServices,
  }
  const { app } = createBackendApp(options)
  const status = await app.request('/public-services/status')
  assert.equal(status.status, 200)
  assert.deepEqual(
    signals.map(s => [s.operation, s.actor, s.outcome]),
    [['guest.status', 'unknown', 'succeeded']],
  )
  assert.equal(status.headers.get('cache-control'), 'no-store')
  assert.equal(status.headers.has('set-cookie'), false)
  assert.doesNotMatch(
    await status.text(),
    /secret|remaining|limit|apiKey|modelEntryId|https|quota/i,
  )
  const post = (headers: Record<string, string>, body: object = {}) =>
    app.request('/guest-sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  assert.equal((await post({})).status, 403)
  assert.equal((await post({ origin }, { extra: true })).status, 400)
  const created = await post({ origin })
  assert.equal(created.status, 201)
  assert.equal(signals.at(-1)?.operation, 'guest.create')
  const { userId, kind, ...other } = await created.json()
  assert.equal(kind, 'anonymous')
  assert.deepEqual(other, {})
  const cookie = created.headers
    .getSetCookie()
    .map(s => s.split(';')[0])
    .join('; ')
  try {
    const headers = { origin, cookie, 'X-Expected-User-Id': userId }
    const reused = await post(headers)
    assert.equal(reused.status, 200)
    assert.equal((await reused.json()).userId, userId)
    assert.equal(
      (await app.request('/public-services/status', { headers })).status,
      200,
    )
    assert.equal((await app.request('/settings', { headers })).status, 403)
    publicServices.model = null
    assert.equal(
      (await app.request('/public-services/status?intent=chat')).status,
      403,
    )
    assert.equal((await post(headers)).status, 200)
    assert.equal(
      (await app.request('/knowledge-docs', { headers })).status,
      200,
    )
  } finally {
    await pools.appPool.query('delete from auth."user" where id=$1', [userId])
  }
})

test('全站模型额度用尽或未配置时仍可创建无模型绑定的游客工作区', async t => {
  const pools = await prepareIdentityDatabase()
  t.after(() => pools.close())
  const origin = 'http://127.0.0.1:4191'
  const publicServices = readPublicServices({
    BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
    BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
    BACKEND_PUBLIC_MODEL_API_KEY: 'synthetic',
  })
  publicServices.limits.model.global = 0
  const { app } = createBackendApp({
    baseURL: origin,
    pools,
    origins: [origin],
    registrationOpen: false,
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    publicServices,
  })
  for (const configured of [true, false]) {
    if (!configured) publicServices.model = null
    for (const intent of ['knowledge', 'retellings', 'chat']) {
      const res = await app.request('/guest-sessions', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ intent }),
      })
      assert.equal(res.status, 201, intent)
      const { userId } = await res.json()
      try {
        const headers = {
          cookie: res.headers
            .getSetCookie()
            .map(s => s.split(';')[0])
            .join('; '),
          'X-Expected-User-Id': userId,
        }
        assert.equal(
          (await app.request('/knowledge-docs', { headers })).status,
          200,
        )
        const bindings = await pools.appPool.query(
          'select id from app.model_connections where user_id=$1',
          [userId],
        )
        assert.equal(bindings.rowCount, 0)
      } finally {
        await pools.appPool.query('delete from auth."user" where id=$1', [
          userId,
        ])
      }
    }
    assert.equal(
      (await app.request('/public-services/status?intent=chat')).status,
      configured ? 429 : 403,
    )
  }
})
