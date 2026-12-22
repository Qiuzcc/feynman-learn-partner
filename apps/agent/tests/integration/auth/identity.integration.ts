import assert from 'node:assert/strict'
import test from 'node:test'
import { credentials, startFixture } from '../../helpers/auth'

test('身份接口隔离当前会话，数据库故障时拒绝返回身份', async t => {
  const f = await startFixture(true)
  t.after(f.close)
  const a = await f.client(),
    b = await f.client()
  const denied = async (client: typeof a) => {
    assert.equal((await client.http.get('/identity')).status(), 401)
  }
  await denied(a)
  const first = credentials()
  const ia = (await (await a.post('sign-up/email', first)).json()).user.id
  const ib = (await (await b.post('sign-up/email', credentials())).json()).user
    .id
  assert.notEqual(ia, ib)
  const check = async (client: typeof a, id: string) => {
    assert.deepEqual(await (await client.http.get('/identity')).json(), {
      kind: 'member',
      userId: id,
      resourceId: id,
    })
  }
  await Promise.all([check(a, ia), check(b, ib)])
  assert.equal((await a.http.get('/api/agents')).status(), 404)
  await a.post('sign-out', {})
  await denied(a)
  await a.post('sign-in/email', first)
  await f.pools.appPool.query(
    "update auth.session set expires_at=now() - interval '1 minute' where user_id=$1",
    [ia],
  )
  await denied(a)
  await a.post('sign-in/email', first)
  const another = await f.client()
  await another.post('sign-in/email', first)
  await another.post('revoke-other-sessions', {})
  await denied(a)
  const failure = t.mock.method(f.pools.appPool, 'query', async () => {
    throw new Error('测试连接不可用')
  })
  try {
    const response = await b.http.get('/identity')
    assert.equal(response.status(), 503)
    assert.equal(await response.text(), '')
  } finally {
    failure.mock.restore()
  }
  await check(b, ib)
})
