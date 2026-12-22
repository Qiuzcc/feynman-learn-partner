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
  const options = {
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
  assert.equal(status.headers.get('cache-control'), 'no-store')
  assert.equal(status.headers.has('set-cookie'), false)
  assert.doesNotMatch(
    await status.text(),
    /secret|remaining|limit|apiKey|modelEntryId|https|quota/i,
  )
  const post = (headers: Record<string, string>) =>
    app.request('/guest-sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ intent: 'chat' }),
    })
  assert.equal((await post({})).status, 403)
  const created = await post({ origin })
  assert.equal(created.status, 201)
  const { userId, kind, ...other } = await created.json()
  assert.equal(kind, 'anonymous')
  assert.deepEqual(other, {})
  const cookie = created.headers
    .getSetCookie()
    .map(s => s.split(';')[0])
    .join('; ')
  try {
    const headers = { origin, cookie, 'X-Expected-User-Id': userId }
    assert.equal((await post(headers)).status, 200)
    assert.equal(
      (await app.request('/public-services/status', { headers })).status,
      200,
    )
    assert.equal((await app.request('/settings', { headers })).status, 403)
    publicServices.model = null
    assert.equal((await post({ origin })).status, 403)
    assert.equal((await post(headers)).status, 200)
    assert.equal(
      (await app.request('/knowledge-docs', { headers })).status,
      200,
    )
  } finally {
    await pools.appPool.query('delete from auth."user" where id=$1', [userId])
  }
})
