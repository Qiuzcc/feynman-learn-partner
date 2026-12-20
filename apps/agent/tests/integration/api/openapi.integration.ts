import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { prepareBackendDatabase } from '../../helpers/backend'
import { createBackendApp } from '../../../src/api/server'

test('公开探针与注册状态无需登录，身份查询必须登录', async () => {
  const pools = await prepareBackendDatabase()
  try {
    const { app } = createBackendApp({
      pools,
      baseURL: 'http://127.0.0.1:4198',
      origins: [],
      secret: randomBytes(32).toString('hex'),
      encryptionKey: randomBytes(32).toString('base64'),
      registrationOpen: false,
    })
    const ready = await app.request('/readyz')
    assert.equal(ready.status, 200)
    assert.equal(await ready.text(), '')
    const response = await app.request('/auth/registration-status')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), { open: false })
    assert.equal((await app.request('/identity')).status, 401)
    const spec = app.getOpenAPI31Document({
      openapi: '3.1.0',
      info: { title: 'API', version: '1' },
    })
    assert.ok(spec.paths?.['/identity']?.get?.responses?.[401])
    assert.ok(spec.paths?.['/readyz']?.get?.responses?.[503])
    assert.equal(spec.paths?.['/chat/{agentId}'], undefined)
  } finally {
    await pools.close()
  }
})
